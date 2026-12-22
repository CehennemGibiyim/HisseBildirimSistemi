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
/** githack önbelleği birkaç dakika gecikebilir; kaynağa göre bu kadar geride olması normaldir. */
const MIRROR_MAX_LAG_MS = 10 * MINUTE;
/** githack geçici olarak eski önbellek döndürebilir; tazelik bu süre boyunca yoklanır. */
const MIRROR_POLL_TIMEOUT_MS = Number(process.env.MIRROR_POLL_TIMEOUT_MS ?? 2 * MINUTE);
const MIRROR_POLL_INTERVAL_MS = Number(process.env.MIRROR_POLL_INTERVAL_MS ?? 15_000);

/** Ayna eski bir önbellek olabilir; sağlık alanları yoksa uygulamanın yaptığı gibi fetchedAt ve 0 varsayılır. */
function snapshotErrors(data) {
  if (!data || typeof data !== "object") return ["veri yok"];
  return validateSnapshot({
    ...data,
    lastSuccessAt: data.lastSuccessAt ?? data.fetchedAt,
    failedTurns: data.failedTurns ?? 0,
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url) {
  const res = await fetch(`${url}?cb=${Date.now()}`, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = await res.json().catch(() => null);
  return { res, body };
}

/** Kaynağın (raw) şu anki anlık görüntüsü; tazelik karşılaştırmasında ölçü olur. */
async function sourceSnapshot() {
  try {
    const { res, body } = await fetchJson(RAW_URL);
    if (res.ok && body && typeof body === "object" && Number.isFinite(body.fetchedAt)) return body;
  } catch {
    /* kaynak geçici olarak erişilemez olabilir */
  }
  return null;
}

/**
 * Ayna verisi taze mi?
 * Mutlak yaş sınırı geçilse bile kaynak da eskiyse (ör. tarama turu üst üste başarısız)
 * ayna kaynağın kendi verisini tazeymiş gibi sunuyor demektir.
 */
function mirrorFreshness(body, source) {
  if (!body || typeof body !== "object") {
    return { errors: ["veri yok"], ageMs: null, lagMs: null, fresh: false };
  }
  const errors = snapshotErrors(body);
  const ageMs = Math.max(0, Date.now() - body.fetchedAt);
  const lagMs = source ? Math.max(0, source.fetchedAt - body.fetchedAt) : null;
  const followsSource = lagMs !== null && lagMs <= MIRROR_MAX_LAG_MS;
  return {
    errors,
    ageMs,
    lagMs,
    fresh: errors.length === 0 && (ageMs <= MIRROR_MAX_AGE_MS || followsSource),
  };
}

function freshnessDetail(state, body) {
  if (state.errors.length) return state.errors.slice(0, 2).join(" | ");
  const parts = [`${body.quotes.length} hisse`, `${Math.round(state.ageMs / MINUTE)} dk yaşında`];
  if (state.lagMs !== null) parts.push(`kaynaktan ${Math.round(state.lagMs / MINUTE)} dk geride`);
  return parts.join(", ");
}

/**
 * githack bazen eski önbellek döndürür (stale-if-error) ya da kısa süre erişilemez.
 * Tek eski yanıt testi düşürmesin: süre dolana kadar tazelenmesini bekle.
 */
async function waitForFreshMirror(log = () => {}) {
  const deadline = Date.now() + MIRROR_POLL_TIMEOUT_MS;
  let source = null;
  for (let attempt = 1; ; attempt++) {
    let res = null;
    let body = null;
    let failure = null;
    try {
      ({ res, body } = await fetchJson(MIRROR_URL));
    } catch (error) {
      failure = error;
    }
    source = (await sourceSnapshot()) ?? source;
    const state = mirrorFreshness(body, source);
    const ok = !failure && Boolean(res?.ok) && state.fresh;
    const detail =
      failure?.message ??
      (!res?.ok ? `HTTP ${res?.status}` : state.errors[0] ?? freshnessDetail(state, body));
    log(`${attempt}. deneme: ${ok ? "taze" : "taze değil"} (${detail})`);
    if (ok || Date.now() + MIRROR_POLL_INTERVAL_MS > deadline) {
      return { ...state, ok, detail, attempts: attempt, body, source };
    }
    await sleep(MIRROR_POLL_INTERVAL_MS);
  }
}

export async function runExtraChecks(browser, { url, check }) {
  /* 4) Ayna: birincil veri kaynağı (raw) engellenince sayfa taze aynadan açılmalı */
  console.log("\n4) Ayna (raw engelli, 390px)");
  {
    // githack önbelleği dalgalandığı için önce tazelenmesini bekle.
    const log = (line) => console.log(`  .. ${line}`);
    let mirror = await waitForFreshMirror(log);
    check(
      "taze ayna dosyası erişilebilir, şeması geçerli ve taze",
      mirror.ok,
      mirror.ok
        ? `${freshnessDetail(mirror, mirror.body)}${mirror.attempts > 1 ? `, ${mirror.attempts}. denemede` : ""}`
        : `${mirror.detail} (${mirror.attempts} deneme)`,
    );

    let pageState = null;
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) {
        await sleep(MIRROR_POLL_INTERVAL_MS);
        mirror = await waitForFreshMirror(log);
      }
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
      const state = mirrorFreshness(data, mirror.source ?? (await sourceSnapshot()));
      pageState = { loaded, info, mirrorUrl, data, state };
      await ctx.close();

      const fromFreshMirror =
        state.fresh && /(raw\.githack\.com|cdn\.jsdelivr\.net)/.test(mirrorUrl);
      if (fromFreshMirror) break;
      if (attempt < 2) log("sayfa aynadan taze veri alamadı, yeniden denenecek");
    }

    const { loaded, info, mirrorUrl, data, state } = pageState;
    check("ayna açıldı (raw engelli)", loaded && info.movers > 0, `${info.movers} hisse`);
    check(
      "ayna taze kaynaktan geldi",
      state.fresh && /(raw\.githack\.com|cdn\.jsdelivr\.net)/.test(mirrorUrl),
      `${mirrorUrl || "ayna yanıtı yok"}${state.errors.length === 0 ? `, ${freshnessDetail(state, data)}` : ""}`,
    );
    check("ayna verisi şeması geçerli ve taze", state.fresh, freshnessDetail(state, data));
    check("ayna modunda yedeğe düşülmedi", !info.fallback && !info.offline);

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
