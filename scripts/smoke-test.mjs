#!/usr/bin/env node
/**
 * Yayın sonrası duman testi.
 * Kontroller: sayfa açılışı, liste satır yükseklikleri (sıkışma), dar ekran taşması,
 * çevrimdışı yenileme (kabuk + önbellekten veri + çevrimdışı notu) ve tarama sağlığı şeridi.
 *
 * Kullanım: node scripts/smoke-test.mjs
 * Adres: BASE_URL ortam değişkeni (varsayılan: GitHub Pages sitesi).
 */
import { chromium } from "playwright";
import { validateSnapshot } from "./validate-data.mjs";

const BASE = process.env.BASE_URL ?? "https://cehennemgibiyim.github.io/HisseBildirimSistemi/";
const bust = `smoke=${Date.now()}`;
const url = () => `${BASE}${BASE.includes("?") ? "&" : "?"}${bust}`;
const scopePath = new URL(BASE).pathname;
const origin = new URL(BASE).origin;

const passes = [];
const failures = [];

function check(name, ok, detail = "") {
  const line = `${name}${detail ? ` — ${detail}` : ""}`;
  if (ok) {
    passes.push(line);
    console.log(`  OK   ${line}`);
  } else {
    failures.push(line);
    console.log(`  FAIL ${line}`);
  }
}

async function waitForData(page) {
  await page.waitForSelector(".movers__body .mover", { timeout: 30000 });
  await page.waitForTimeout(1200);
}

/** Kaydırmalı listelerde satırlar kırpılmış mı (sıkışmış mı) ve üst üste biniyor mu? */
function rowReport(page) {
  return page.evaluate(() => {
    const lists = [
      { name: "signal", nodes: [...document.querySelectorAll(".signal-list .signal")] },
      { name: "mover", nodes: [...document.querySelectorAll(".movers__body .mover")] },
    ];
    const out = {};
    for (const { name, nodes } of lists) {
      let clipped = 0;
      let overlap = 0;
      let minHeight = Infinity;
      for (let i = 0; i < nodes.length; i++) {
        const el = nodes[i];
        const rect = el.getBoundingClientRect();
        minHeight = Math.min(minHeight, Math.round(rect.height));
        if (rect.height + 2 < el.scrollHeight) clipped++;
        if (i > 0) {
          const prev = nodes[i - 1].getBoundingClientRect();
          if (rect.top + 1 < prev.bottom) overlap++;
        }
      }
      out[name] = {
        count: nodes.length,
        clipped,
        overlap,
        minHeight: nodes.length ? minHeight : null,
      };
    }
    return out;
  });
}

const browser = await chromium.launch();
try {
  /* 1) Masaüstü: sayfa açılışı ve liste satır yükseklikleri */
  console.log("\n1) Masaüstü (1440px)");
  {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    let livePayload = null;
    page.on("response", (resp) => {
      if (resp.request().method() !== "GET") return;
      if (!/(raw\.githubusercontent\.com|cdn\.jsdelivr\.net).*market\.json/.test(resp.url())) return;
      livePayload = resp.json().catch(() => null);
    });

    const resp = await page.goto(url(), { waitUntil: "domcontentloaded", timeout: 30000 });
    check("sayfa açıldı", resp?.status() === 200, `HTTP ${resp?.status()}`);
    await waitForData(page);

    const info = await page.evaluate(() => ({
      title: document.title,
      heading: document.querySelector(".brand__text h1")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      signals: document.querySelectorAll(".signal-list .signal").length,
      movers: document.querySelectorAll(".movers__body .mover").length,
    }));
    check(
      "başlık ve marka görünür",
      /Borsa Sinyal Radarı/i.test(info.title) && /SİNYAL RADARI/i.test(info.heading),
      info.title,
    );
    check("veri listeleri dolu", info.movers > 0, `${info.signals} sinyal, ${info.movers} hisse`);
    check("uygulama hatası yok", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));

    const liveData = await livePayload;
    const dataErrors = liveData ? validateSnapshot(liveData) : ["canlı veri yanıtı yakalanamadı"];
    check(
      "canlı veri şeması geçerli, liste boş değil",
      dataErrors.length === 0,
      liveData ? `${liveData.quotes.length} hisse, başarısız tur ${liveData.failedTurns}` : dataErrors[0],
    );
    check(
      "yedek dosyaya düşülmedi",
      !(await page.evaluate(() => document.body.innerText.includes("Canlı tarama akışı yok"))),
    );

    const health = await page.evaluate(() => ({
      text: document.querySelector(".scan-health")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
      warn: Boolean(document.querySelector(".scan-health--warn")),
    }));
    check(
      "tarama sağlığı görünür",
      /Son başarılı tarama/.test(health.text) && /başarısız tur \d+/.test(health.text),
      health.text || "şerit yok",
    );

    const rows = await rowReport(page);
    for (const [name, r] of Object.entries(rows)) {
      if (r.count === 0) continue;
      check(
        `${name} satırları sıkışmamış`,
        r.clipped === 0 && r.overlap === 0,
        `en düşük yükseklik ${r.minHeight}px, kırpılan ${r.clipped}, çakışan ${r.overlap}`,
      );
    }

    // Piyasa seçici: seçenekler listelenir ve seçim listeyi o piyasaya süzer.
    const picker = await page.evaluate(() => {
      const select = document.querySelector('select[aria-label="Piyasa seçimi"]');
      return { exists: Boolean(select), options: select ? [...select.options].map((o) => o.value) : [] };
    });
    check(
      "piyasa seçici görünür ve seçenek sunar",
      picker.exists && picker.options.includes("ALL") && picker.options.length >= 2,
      picker.options.join(", ") || "seçici yok",
    );
    check(
      "piyasa seçici ABD dışı piyasaları da sunar",
      picker.options.includes("turkey") && picker.options.includes("germany"),
      `${picker.options.length} seçenek`,
    );
    if (picker.exists && picker.options.includes("turkey")) {
      const target = "turkey";
      let switched = true;
      try {
        await page.selectOption('select[aria-label="Piyasa seçimi"]', target);
        await page.waitForFunction(
          () => {
            const sub = document.querySelector(".panel--movers .panel__sub")?.textContent ?? "";
            return sub.includes("Türkiye") && !sub.includes("dünya");
          },
          undefined,
          { timeout: 20000 },
        );
      } catch {
        switched = false;
      }
      const filtered = await page.evaluate(() => ({
        sub: document.querySelector(".panel--movers .panel__sub")?.textContent?.replace(/\s+/g, " ").trim() ?? "",
        movers: document.querySelectorAll(".movers__body .mover").length,
      }));
      check(
        `piyasa seçimi (Türkiye) listeyi süzer`,
        switched && filtered.movers > 0,
        `${filtered.movers} hisse · ${filtered.sub}`,
      );
    }
    await ctx.close();
  }

  /* 2) Dar ekran: yatay taşma ve satırlar */
  for (const width of [320, 390]) {
    console.log(`\n2) Dar ekran (${width}px)`);
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(url(), { waitUntil: "domcontentloaded", timeout: 30000 });
    await waitForData(page);

    const o = await page.evaluate(() => ({
      vw: window.innerWidth,
      docW: document.documentElement.scrollWidth,
      bodyW: document.body.scrollWidth,
    }));
    check(`${width}px yatay taşma yok`, o.docW <= o.vw && o.bodyW <= o.vw, `sayfa ${Math.max(o.docW, o.bodyW)}px / ekran ${o.vw}px`);

    const rows = await rowReport(page);
    const bad = Object.entries(rows).filter(([, r]) => r.count > 0 && (r.clipped > 0 || r.overlap > 0));
    check(
      `${width}px liste satırları sıkışmamış`,
      rows.mover.count > 0 && bad.length === 0,
      `hisse en düşük ${rows.mover.minHeight}px, sinyal en düşük ${rows.signal.minHeight ?? "-"}px`,
    );
    await ctx.close();
  }

  /* 3) Çevrimdışı yenileme */
  console.log("\n3) Çevrimdışı yenileme (390px)");
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await ctx.newPage();
    await page.goto(url(), { waitUntil: "domcontentloaded", timeout: 30000 });
    await waitForData(page);

    // Service worker'ın kurulup sayfayı kontrol etmesini bekle.
    let swReady = true;
    try {
      await page.waitForFunction(
        async (scope) => {
          const reg = await navigator.serviceWorker.getRegistration(scope);
          return Boolean(reg && reg.active && navigator.serviceWorker.controller);
        },
        scopePath,
        { timeout: 45000 },
      );
    } catch {
      swReady = false;
    }
    check("service worker etkin", swReady);
    await page.waitForTimeout(1500);

    const failedSameOrigin = [];
    page.on("requestfailed", (req) => {
      try {
        if (new URL(req.url()).origin === origin) failedSameOrigin.push(req.url());
      } catch {
        /* geçersiz adres */
      }
    });

    await ctx.setOffline(true);
    let reloaded = true;
    try {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 30000 });
    } catch {
      reloaded = false;
    }
    check("çevrimdışı yenileme açıldı", reloaded);

    if (reloaded) {
      let noteShown = true;
      try {
        await page.waitForSelector(".offline-note", { timeout: 15000 });
      } catch {
        noteShown = false;
      }
      await waitForData(page).catch(() => undefined);

      const off = await page.evaluate(() => {
        const note = document.querySelector(".offline-note");
        const style = getComputedStyle(document.body);
        return {
          note: note?.textContent?.trim() ?? null,
          movers: document.querySelectorAll(".movers__body .mover").length,
          bg: style.backgroundColor,
          bgImage: style.backgroundImage,
          title: document.title,
        };
      });
      check("çevrimdışı notu görünür", noteShown && /Çevrimdışı/.test(off.note ?? ""), off.note ?? "not yok");
      check("çevrimdışı başlık doğru", /Borsa Sinyal Radarı/i.test(off.title), off.title);
      check("veri önbellekten geldi", off.movers > 0, `${off.movers} hisse satırı`);
      // Stilsiz sayfada gövde zemini saydam olur.
      check("çevrimdışı sayfa stilli", off.bg !== "rgba(0, 0, 0, 0)" || off.bgImage !== "none", `zemin ${off.bg}`);
      check("aynı köken istekleri önbellekten karşılandı", failedSameOrigin.length === 0, failedSameOrigin.slice(0, 2).join(" | "));

      const rows = await rowReport(page);
      check(
        "çevrimdışı liste satırları sıkışmamış",
        rows.mover.count > 0 && rows.mover.clipped === 0 && rows.mover.overlap === 0,
        `en düşük ${rows.mover.minHeight}px, kırpılan ${rows.mover.clipped}, çakışan ${rows.mover.overlap}`,
      );
    }

    await ctx.setOffline(false);
    await ctx.close();
  }
} finally {
  await browser.close();
}

console.log(`\nDuman testi sonucu: ${passes.length} geçti, ${failures.length} başarısız`);
if (failures.length) {
  console.error(`Başarısız kontroller:\n- ${failures.join("\n- ")}`);
  process.exit(1);
}
