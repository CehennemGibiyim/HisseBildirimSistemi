/**
 * Duman testi ek kontrolleri: taze ayna (githack) ve yedek ayna (jsDelivr), seans tatili / erken kapanış.
 * smoke-test.mjs içinden çağrılabilir; `node scripts/smoke-extra.mjs` ile tek başına da çalışır.
 */
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { validateSnapshot } from "./validate-data.mjs";

const RAW_URL = "https://raw.githubusercontent.com/CehennemGibiyim/HisseBildirimSistemi/data/market.json";
const MIRROR_URL = "https://raw.githack.com/CehennemGibiyim/HisseBildirimSistemi/data/market.json";
const FALLBACK_MIRROR_URL = "https://cdn.jsdelivr.net/gh/CehennemGibiyim/HisseBildirimSistemi@data/market.json";
const MINUTE = 60_000;
/** Aynadan gelen veri bundan eskiyse taze sayılmaz. */
const MIRROR_MAX_AGE_MS = 15 * MINUTE;

/** Ayna eski bir önbellek olabilir; sağlık alanları yoksa uygulamanın yaptığı gibi fetchedAt ve 0 varsayılır. */
function snapshotErrors(data) {
  if (!data || typeof data !== "object") return ["veri yok"];
  return validateSnapshot({
    ...data,
    lastSuccessAt: data.lastSuccessAt ?? data.fetchedAt,
    failedTurns: data.failedTurns ?? 0,
  });
}

export async function runExtraChecks(browser, { url, check }) {
  /* 4) Ayna: birincil veri kaynağı (raw) engellenince sayfa taze aynadan açılmalı */
  console.log("\n4) Ayna (raw engelli, 390px)");
  {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
    const page = await ctx.newPage();
    await page.route(/raw\.githubusercontent\.com/, (route) => route.abort());
    let mirrorPayload = null;
    let mirrorUrl = "";
    page.on("response", (resp) => {
      if (resp.request().method() !== "GET") return;
      if (!/(raw\.githack\.com|cdn\.jsdelivr\.net).*market\.json/.test(resp.url())) return;
      mirrorUrl = resp.url();
      mirrorPayload = resp.json().catch(() => null);
    });

    let loaded = true;
    try {
      await page.goto(url(), { waitUntil: "domcontentloaded", timeout: 30000 });
      await page.waitForSelector(".movers__body .mover", { timeout: 30000 });
    } catch {
      loaded = false;
    }
    await page.waitForTimeout(1200);

    const info = await page.evaluate(() => ({
      movers: document.querySelectorAll(".movers__body .mover").length,
      fallback: document.body.innerText.includes("Canlı tarama akışı yok"),
      offline: Boolean(document.querySelector(".offline-note")),
    }));
    const data = await mirrorPayload;
    const errors = data ? snapshotErrors(data) : ["ayna yanıtı yakalanamadı"];
    const ageMs = data ? Math.max(0, Date.now() - data.fetchedAt) : null;
    check("ayna açıldı (raw engelli)", loaded && info.movers > 0, `${info.movers} hisse`);
    check("ayna taze kaynaktan geldi", /raw\.githack\.com/.test(mirrorUrl), mirrorUrl || "ayna yanıtı yok");
    check(
      "ayna verisi şeması geçerli ve taze",
      errors.length === 0 && ageMs !== null && ageMs <= MIRROR_MAX_AGE_MS,
      errors[0] ?? `${data?.quotes.length} hisse, ${Math.round(ageMs / MINUTE)} dk yaşında`,
    );
    check("ayna modunda yedeğe düşülmedi", !info.fallback && !info.offline);
    await ctx.close();

    // Sayfadan bağımsız: taze ayna (githack) erişilebilir, şeması geçerli ve taze mi?
    try {
      const res = await fetch(`${MIRROR_URL}?cb=${Date.now()}`, { signal: AbortSignal.timeout(20000) });
      const body = await res.json();
      const mirrorErrors = snapshotErrors(body);
      const age = Math.max(0, Date.now() - body.fetchedAt);
      check(
        "taze ayna dosyası erişilebilir, şeması geçerli ve taze",
        res.ok && mirrorErrors.length === 0 && age <= MIRROR_MAX_AGE_MS,
        mirrorErrors.slice(0, 2).join(" | ") || `${body.quotes.length} hisse, ${Math.round(age / MINUTE)} dk yaşında`,
      );
    } catch (error) {
      check("taze ayna dosyası erişilebilir, şeması geçerli ve taze", false, String(error?.message ?? error));
    }

    // Yedek ayna (jsDelivr) hâlâ erişilebilir ve şeması geçerli mi? Tazelik beklenmez.
    try {
      const res = await fetch(`${FALLBACK_MIRROR_URL}?cb=${Date.now()}`, { signal: AbortSignal.timeout(20000) });
      const body = await res.json();
      const fallbackErrors = snapshotErrors(body);
      check(
        "yedek ayna (jsDelivr) erişilebilir ve şeması geçerli",
        res.ok && fallbackErrors.length === 0,
        fallbackErrors.slice(0, 2).join(" | ") || `${body.quotes.length} hisse`,
      );
    } catch (error) {
      check("yedek ayna (jsDelivr) erişilebilir ve şeması geçerli", false, String(error?.message ?? error));
    }
  }

  /* 5) Seans tatili ve erken kapanış: cihaz saatini bilinen bir ana kaydırıp
     sunucu saatini veri zamanından senkronlatırız; etiket ve geri sayım doğru olmalı. */
  console.log("\n5) Tatil ve erken kapanış (sunucu saati taklidi)");
  try {
    const baseRes = await fetch(`${RAW_URL}?cb=${Date.now()}`, { signal: AbortSignal.timeout(20000) });
    const baseData = await baseRes.json();
    if (!baseRes.ok || validateSnapshot(baseData).length) throw new Error("gerçek veri alınamadı/geçersiz");

    const cases = [
      { name: "Şükran Günü 2026 (tatil)", iso: "2026-11-26T16:00:00Z", label: "Resmî tatil", open: false, next: "Açılışa 22 sa 30 dk" },
      { name: "Noel arifesi 2026 (erken kapanış)", iso: "2026-12-24T17:00:00Z", label: "Seans açık", open: true, next: "Kapanışa 1 sa" },
      { name: "Normal pazartesi 2026", iso: "2026-12-21T15:00:00Z", label: "Seans açık", open: true, next: "Kapanışa 6 sa" },
    ];

    for (const c of cases) {
      const target = Date.parse(c.iso);
      const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
      const page = await ctx.newPage();
      await page.addInitScript((t) => {
        const RealDate = Date;
        const shift = t - RealDate.now();
        class ShiftedDate extends RealDate {
          constructor(...args) {
            if (args.length === 0) super(RealDate.now() + shift);
            else super(...args);
          }
          static now() {
            return RealDate.now() + shift;
          }
        }
        window.Date = ShiftedDate;
      }, target);
      await page.route("**/raw.githubusercontent.com/**", async (route) => {
        if (route.request().method() !== "GET") {
          return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*" }, body: "" });
        }
        const data = { ...baseData, fetchedAt: target, lastSuccessAt: target };
        await route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(data),
        });
      });

      let shown = true;
      try {
        await page.goto(url(), { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.waitForSelector(".movers__body .mover", { timeout: 30000 });
      } catch {
        shown = false;
      }
      await page.waitForTimeout(1000);

      const s = await page.evaluate(() => {
        const el = document.querySelector(".session");
        return {
          label: el?.textContent?.replace(/\s+/g, " ").trim() ?? "",
          open: Boolean(el && el.classList.contains("session--open")),
          text: document.body.innerText.replace(/\s+/g, " "),
        };
      });
      const labelOk = s.label.includes(c.label);
      const openOk = s.open === c.open;
      const nextOk = s.text.includes(c.next);
      check(
        `${c.name}: ${c.label}, ${c.next}`,
        shown && labelOk && openOk && nextOk,
        s.label || "seans etiketi yok",
      );
      await ctx.close();
    }
  } catch (error) {
    check("tatil ve erken kapanış kontrolleri", false, String(error?.message ?? error));
  }
}

/* Doğrudan çalıştırılırsa (node scripts/smoke-extra.mjs) kendi tarayıcısını açar. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const BASE = process.env.BASE_URL ?? "https://cehennemgibiyim.github.io/HisseBildirimSistemi/";
  const bust = `smoke=${Date.now()}`;
  const url = () => `${BASE}${BASE.includes("?") ? "&" : "?"}${bust}`;
  const passes = [];
  const failures = [];
  const check = (name, ok, detail = "") => {
    const line = `${name}${detail ? ` — ${detail}` : ""}`;
    if (ok) {
      passes.push(line);
      console.log(`  OK   ${line}`);
    } else {
      failures.push(line);
      console.log(`  FAIL ${line}`);
    }
  };
  const browser = await chromium.launch();
  try {
    await runExtraChecks(browser, { url, check });
  } finally {
    await browser.close();
  }
  console.log(`\nEk duman kontrolleri sonucu: ${passes.length} geçti, ${failures.length} başarısız`);
  if (failures.length) {
    console.error(`Başarısız kontroller:\n- ${failures.join("\n- ")}`);
    process.exit(1);
  }
}
