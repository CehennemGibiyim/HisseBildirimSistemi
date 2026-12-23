#!/usr/bin/env node
/**
 * Dünya borsa tarama anlık görüntüsü üretir (71 ülke piyasası).
 *
 * Statik site (GitHub Pages) tarayıcıdan TradingView'a istek atamaz (CORS kapalı),
 * bu yüzden tarama GitHub Actions içinde burada yapılır ve `data` dalına yazılır.
 * Site bu dosyayı 2 dakikada bir okur; dosya 2 dakikada bir tazelenir.
 */

import { mkdir, writeFile, readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { validateSnapshot } from "./validate-data.mjs";
import { publicLedger, updateLedger } from "./ledger.mjs";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const RSS_BASE = "https://feeds.finance.yahoo.com/rss/2.0/headline";

/** Taranan ülke piyasaları (TradingView tarayıcı yolları). Sıra arayüzdeki gruplarla aynıdır. */
const MARKETS = [
  "america",
  "uk", "germany", "france", "netherlands", "belgium", "luxembourg", "ireland", "spain", "portugal",
  "italy", "switzerland", "austria", "sweden", "norway", "denmark", "finland", "iceland", "poland",
  "czech", "slovakia", "hungary", "romania", "bulgaria", "croatia", "slovenia", "serbia", "greece",
  "cyprus", "estonia", "latvia", "lithuania", "russia", "turkey",
  "japan", "china", "hongkong", "taiwan", "korea", "india", "pakistan", "bangladesh", "srilanka",
  "singapore", "malaysia", "indonesia", "thailand", "philippines", "vietnam", "australia", "newzealand",
  "canada", "mexico", "brazil", "argentina", "chile", "colombia", "peru", "venezuela",
  "ksa", "uae", "qatar", "kuwait", "bahrain", "oman", "israel", "egypt", "morocco", "tunisia", "kenya",
  "nigeria",
];

/**
 * Bazı ülkelerde aynı şirket birden çok salonda listelenir (ör. Almanya'nın bölgesel
 * borsaları). Yalnızca birincil salonlar taranır; yoksa liste aynı hisselerle dolar.
 */
const EXCHANGE_ALLOW = {
  uk: ["LSE"],
  germany: ["XETR"],
  canada: ["TSX", "TSXV", "NEO"],
  china: ["SSE", "SZSE"],
  india: ["NSE", "BSE"],
  switzerland: ["SIX"],
  sweden: ["OMXSTO", "NGM"],
  mexico: ["BMV", "BIVA"],
  uae: ["ADX", "DFM"],
};

/** ABD borsaları: haber toplama sırası. */
const US_EXCHANGES = ["NASDAQ", "NYSE", "AMEX", "OTC", "CBOE"];

/** Yahoo Finance sembol son ekleri; bilinmeyen borsa için haber toplanmaz. */
const NEWS_SUFFIX = {
  NASDAQ: "", NYSE: "", AMEX: "", OTC: "", CBOE: "",
  ASX: ".AX", VIE: ".VI", BMFBOVESPA: ".SA", PSECZ: ".PR", NEO: ".NE", TSX: ".TO", TSXV: ".V",
  CSE: ".CN", DSEBD: ".BD", BCS: ".SN", SZSE: ".SZ", SSE: ".SS", OMXCOP: ".CO", OMXTSE: ".TL",
  EGX: ".CA", OMXHEX: ".HE", ATHEX: ".AT", BET: ".RO", XETR: ".DE", OMXICE: ".IC", HKEX: ".HK",
  IDX: ".JK", BSE: ".BO", NSE: ".NS", TASE: ".TA", MIL: ".MI", TSE: ".T", KSE: ".KW", MYX: ".KL",
  NZX: ".NZ", NSENG: ".LG", PSX: ".KA", BMV: ".MX", BIVA: ".MX", OSL: ".OL", BVL: ".LM",
  GPW: ".WA", PSE: ".PS", SGX: ".SI", BME: ".MC", OMXSTO: ".ST", SET: ".BK", TPEX: ".TWO",
  TWSE: ".TW", SIX: ".SW", BIST: ".IS", LSE: ".L", ADX: ".AE", DFM: ".AE", BCBA: ".BA",
  HOSE: ".VN", HNX: ".VN", UPCOM: ".VN", KRX: ".KS", TADAWUL: ".SR",
};

const COLUMNS = [
  "name",
  "description",
  "close",
  "change",
  "volume",
  "market_cap_basic",
  "sector",
  "high",
  "low",
  "open",
  "relative_volume_10d_calc",
  "price_52_week_high",
  "exchange",
  "currency",
];

/** Her ülke için istenen satır sayısı; değişime göre sıralı olduğundan en hareketliler gelir. */
const SCAN_RANGE = 1500;
/** ABD en geniş piyasa: daha derin liste tutulur. */
const US_SCAN_RANGE = 3000;
/** Ülke başına tutulan en hareketli hisse sayısı (arayüz zaten en çok 120 satır gösterir). */
const MARKET_KEEP = 120;
/** Eşiğin altında kalmayan hareketler ülke sınırından bağımsız tutulur: sinyal kaybolmasın. */
const MIN_SIGNAL_CHANGE = 10;
/** Ülke başına en çok satır (aşırı hareketli günlerde dosya şişmesin). */
const MAX_MARKET_ROWS = 400;
/** ABD taraması tüm hisseleri korur (mevcut kapsam gerilemesin). */
const KEEP_ALL_MARKETS = new Set(["america"]);

const NEWS_PER_US_EXCHANGE = 4;
const NEWS_PER_MARKET = 2;
const NEWS_LIMIT = 150;
const STREAK_FLOOR = 10;

const OUTPUT = resolve(process.cwd(), "public/data/market.json");
/** Sinyal isabet defteri: iş akışı her turda veri dalından kopyalar. */
const LEDGER_FILE = resolve(process.cwd(), "public/data/ledger.json");
/** Bir turda fiyatı dışarıdan sorulacak en çok vadeli kayıt sayısı. */
const LEDGER_TURN_LOOKUPS = 60;

const NAME_SUFFIX =
  /\s+(Class\s+[A-Z]\s+)?(Common Stock|Ordinary Shares|Common Shares|Capital Stock|American Depositary Shares|Depositary Shares|Subordinate Voting Shares|Voting Shares|Registered Shares|Preferred Stock)\b.*$/i;

const EXCLUDE_NAME =
  /warrant|\bunits?\b|\brights?\b|acquisition corp|acquisition corporation|blank check|\betf\b|\bfund\b|\btrust\b|preferred|notes due|depositary receipt|physical|leveraged|2x|3x/i;

function num(value) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

/** Dosya boyutu binlerce hissede büyümesin diye sayıları yuvarlar. */
function round(value, digits) {
  return Number(value.toFixed(digits));
}

function cleanName(raw, symbol) {
  const name = String(raw ?? "").replace(NAME_SUFFIX, "").trim();
  return name.length >= 2 ? name : symbol;
}

function parseRow(row, market) {
  const ticker = String(row?.s ?? "");
  const symbol = (ticker.includes(":") ? ticker.split(":")[1] : ticker).toUpperCase();
  const d = row?.d ?? [];
  if (!symbol || d.length < 13) return null;

  const name = String(d[1] ?? d[0] ?? symbol);
  const exchange = String(d[12] ?? (ticker.includes(":") ? ticker.split(":")[0] : "")).toUpperCase();
  if (!exchange) return null;
  if (EXCHANGE_ALLOW[market] && !EXCHANGE_ALLOW[market].includes(exchange)) return null;

  const price = num(d[2]);
  const changePct = num(d[3]);
  const high = num(d[7]);
  const low = num(d[8]);
  const open = num(d[9]);

  if (price < 1 || high <= 0 || low <= 0) return null;
  if (EXCLUDE_NAME.test(name)) return null;

  const prevClose = changePct > -100 ? price / (1 + changePct / 100) : price;

  return {
    symbol,
    name: cleanName(name, symbol),
    sector: String(d[6] ?? "Diğer"),
    market,
    exchange,
    currency: String(d[13] ?? "USD").toUpperCase(),
    price: round(price, 4),
    changePct: round(changePct, 2),
    changeAbs: round(price - prevClose, 4),
    prevClose: round(prevClose, 4),
    open: round(open, 4),
    high: round(high, 4),
    low: round(low, 4),
    volume: Math.round(num(d[4])),
    marketCap: Math.round(num(d[5])),
    relVolume: round(num(d[10]), 2),
    week52High: round(num(d[11]), 4),
    streak: 0,
  };
}

async function scanMarket(market) {
  const url = `https://scanner.tradingview.com/${market}/scan`;
  const filter = [
    { left: "close", operation: "greater", right: 1 },
    { left: "market_cap_basic", operation: "greater", right: 10_000_000 },
  ];
  // Borsa süzgeci kaynakta uygulanır: sıralamaya giren binlerce yan liste satırı elenir.
  if (EXCHANGE_ALLOW[market]) {
    filter.push({ left: "exchange", operation: "in_range", right: EXCHANGE_ALLOW[market] });
  }

  const body = {
    filter,
    options: { lang: "en" },
    markets: [market],
    symbols: { query: { types: ["stock"] }, tickers: [] },
    columns: COLUMNS,
    sort: { sortBy: "change", sortOrder: "desc" },
    range: [0, market === "america" ? US_SCAN_RANGE : SCAN_RANGE],
  };

  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      "User-Agent": USER_AGENT,
      Origin: "https://www.tradingview.com",
      Referer: "https://www.tradingview.com/",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const json = await res.json();
  const rows = (json.data ?? []).map((row) => parseRow(row, market)).filter(Boolean);
  return { rows, totalCount: num(json.totalCount) };
}

/** Tüm piyasaları sınırlı eşzamanlılıkla tarar; tek piyasa hatası turu düşürmez. */
async function scanWorld() {
  const results = new Map();
  let cursor = 0;
  let failures = 0;

  async function worker() {
    while (cursor < MARKETS.length) {
      const market = MARKETS[cursor++];
      let lastError = null;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          results.set(market, await scanMarket(market));
          lastError = null;
          break;
        } catch (error) {
          lastError = error;
          await new Promise((done) => setTimeout(done, attempt * 1500));
        }
      }
      if (lastError) {
        failures += 1;
        console.warn(`[scan] ${market}: ${lastError.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: 4 }, worker));

  const rows = [];
  const counts = {};
  let totalCount = 0;
  for (const market of MARKETS) {
    const result = results.get(market);
    if (!result) continue;
    counts[market] = result.totalCount || result.rows.length;
    totalCount += counts[market];
    rows.push(...result.rows);
  }

  if (!rows.length) throw new Error("Tarama sonucu boş döndü");
  return { rows, counts, totalCount, failures };
}

/** Ülke başına satırları sınırlar: en hareketli N hisse + eşiği aşan herkes. */
function capRows(rows) {
  const byMarket = new Map();
  const seen = new Set();
  for (const row of rows) {
    const key = `${row.exchange}:${row.symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    row.key = key;
    const list = byMarket.get(row.market) ?? [];
    list.push(row);
    byMarket.set(row.market, list);
  }

  const kept = [];
  for (const [market, list] of byMarket) {
    const sorted = [...list].sort((a, b) => b.changePct - a.changePct);
    if (KEEP_ALL_MARKETS.has(market)) {
      kept.push(...sorted);
      continue;
    }
    let taken = 0;
    for (const row of sorted) {
      if (taken >= MAX_MARKET_ROWS) break;
      if (taken < MARKET_KEEP || row.changePct >= MIN_SIGNAL_CHANGE) {
        kept.push(row);
        taken += 1;
      }
    }
  }

  kept.sort((a, b) => b.changePct - a.changePct);
  return kept;
}

function decodeEntities(value) {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function tag(block, name) {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return match ? decodeEntities(match[1]) : "";
}

async function headlines(symbol) {
  const url = `${RSS_BASE}?s=${encodeURIComponent(symbol)}&region=US&lang=en-US`;
  const res = await fetch(url, {
    headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`RSS ${res.status}`);

  const xml = await res.text();
  const blocks = xml.match(/<item>[\s\S]*?<\/item>/g) ?? [];
  const items = [];

  for (const block of blocks) {
    const title = tag(block, "title");
    const link = tag(block, "link");
    if (!title || !link) continue;
    items.push({
      title,
      link,
      publisher: tag(block, "source") || "Yahoo Finance",
      publishedAt: Date.parse(tag(block, "pubDate")) || Date.now(),
    });
    if (items.length >= 10) break;
  }

  return items;
}

/**
 * Haber toplanacak sembolleri seçer. Her sembol kendi anahtarıyla saklanır
 * (`BORSA:SEMBOL`), böylece farklı ülkelerdeki aynı kodlar karışmaz.
 */
function newsTargets(rows) {
  const targets = new Map();
  const usRows = rows.filter((row) => US_EXCHANGES.includes(row.exchange));

  // ABD: her borsanın en hareketli hisseleri (haber kapsamı en geniş piyasa).
  for (const exchange of US_EXCHANGES) {
    for (const row of usRows.filter((item) => item.exchange === exchange).slice(0, NEWS_PER_US_EXCHANGE)) {
      targets.set(row.key, row.symbol);
    }
  }
  for (const symbol of ["NVDA", "AAPL", "TSLA"]) {
    const row = usRows.find((item) => item.symbol === symbol);
    if (row) targets.set(row.key, row.symbol);
  }

  // Diğer piyasalar: ülke başına en hareketli iki hisse (Yahoo son eki biliniyorsa).
  for (const market of MARKETS) {
    if (market === "america") continue;
    let added = 0;
    for (const row of rows.filter((item) => item.market === market)) {
      if (targets.size >= NEWS_LIMIT || added >= NEWS_PER_MARKET) break;
      if (NEWS_SUFFIX[row.exchange] === undefined) continue;
      if (targets.has(row.key)) continue;
      targets.set(row.key, `${row.symbol}${NEWS_SUFFIX[row.exchange]}`);
      added += 1;
    }
  }

  return targets;
}

async function collectNews(rows) {
  const targets = newsTargets(rows);
  const news = {};
  const entries = [...targets.entries()];
  let cursor = 0;

  async function worker() {
    while (cursor < entries.length) {
      const [key, yahoo] = entries[cursor++];
      try {
        const items = await headlines(yahoo);
        if (items.length) news[key] = items;
      } catch (error) {
        console.warn(`[news] ${key}: ${error.message}`);
      }
    }
  }

  await Promise.all(Array.from({ length: 8 }, worker));
  return news;
}

async function previous() {
  try {
    return JSON.parse(await readFile(OUTPUT, "utf8"));
  } catch {
    return null;
  }
}

/** Önceki turun anlık görüntüsü (iş akışı her turda prev.json olarak kopyalar). */
async function previousSnapshot() {
  try {
    return JSON.parse(await readFile(resolve(process.cwd(), "public/data/prev.json"), "utf8"));
  } catch {
    return null;
  }
}

/** Önceki sinyal isabet defteri (iş akışı her turda ledger.json olarak kopyalar). */
async function previousLedger() {
  try {
    return JSON.parse(await readFile(LEDGER_FILE, "utf8"));
  } catch {
    return null;
  }
}

/**
 * Vadeli defter kayıtlarının güncel fiyatını TradingView sembol uç noktasından sorar.
 * Taranan liste ülke başına sınırlı olduğundan, listeden düşmüş hisseler buradan bulunur.
 */
async function resolvePrice(key) {
  const url = `https://scanner.tradingview.com/symbol?symbol=${encodeURIComponent(key)}&fields=close`;
  const res = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Origin: "https://www.tradingview.com",
      Referer: "https://www.tradingview.com/",
    },
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const price = num((await res.json())?.close);
  return price > 0 ? price : null;
}

async function resolvePrices(keys) {
  const prices = new Map();
  const list = keys.slice(0, LEDGER_TURN_LOOKUPS);
  let cursor = 0;
  async function worker() {
    while (cursor < list.length) {
      const key = list[cursor++];
      try {
        const price = await resolvePrice(key);
        if (price !== null) prices.set(key, price);
      } catch (error) {
        console.warn(`[defter] ${key}: ${error.message}`);
      }
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  return prices;
}

async function main() {
  let scanResult = null;
  let lastError = null;

  try {
    scanResult = await scanWorld();
  } catch (error) {
    lastError = error;
  }

  if (scanResult) {
    scanResult.rows = capRows(scanResult.rows);
    // Bozuk şema ya da boş liste veri dalına hiç yazılmasın: başarısız tur sayılır.
    const problems = validateSnapshot({
      fetchedAt: 1,
      lastSuccessAt: 1,
      failedTurns: 0,
      totalCount: scanResult.totalCount,
      marketCounts: scanResult.counts,
      quotes: scanResult.rows,
      news: {},
    });
    if (problems.length) {
      lastError = new Error(`Tarama sonucu şeması bozuk: ${problems.slice(0, 3).join("; ")}`);
      scanResult = null;
    }
  }

  if (!scanResult) {
    // Veri dosyası yine de yazılır: fiyatlar korunur, başarısızlık sayacı artar.
    const old = (await previousSnapshot()) ?? (await previous());
    if (old) {
      const failedTurns = num(old.failedTurns) + 1;
      const payload = {
        ...old,
        lastSuccessAt: num(old.lastSuccessAt) || num(old.fetchedAt) || Date.now(),
        failedTurns,
      };
      await mkdir(dirname(OUTPUT), { recursive: true });
      await writeFile(OUTPUT, `${JSON.stringify(payload)}\n`, "utf8");
      console.warn(
        `[scan] tarama başarısız (${lastError?.message}); ardışık ${failedTurns}. başarısız tur, son başarılı tarama ${new Date(payload.lastSuccessAt).toISOString()}`,
      );
      process.exit(0);
    }
    throw lastError ?? new Error("Tarama yapılamadı");
  }

  if (scanResult.failures) {
    console.warn(`[scan] ${scanResult.failures} piyasa bu turda alınamadı`);
  }

  const news = await collectNews(scanResult.rows);

  // Kalıcılık: hisse kaç turdur %10 üzerinde?
  const prev = await previousSnapshot();
  const prevChange = new Map();
  const prevStreak = new Map();
  for (const row of prev?.quotes ?? []) {
    const key = `${row.exchange}:${row.symbol}`;
    prevChange.set(key, num(row.changePct));
    prevStreak.set(key, num(row.streak));
  }
  for (const row of scanResult.rows) {
    if (row.changePct < STREAK_FLOOR) {
      row.streak = 0;
      continue;
    }
    const before = prevChange.get(row.key);
    row.streak = before !== undefined && before >= STREAK_FLOOR ? (prevStreak.get(row.key) ?? 0) + 1 : 1;
  }

  const fetchedAt = Date.now();

  // Sinyal isabet defteri: eşiği aşan yeni sinyalleri kaydet, vadeleri gelenlerin getirisini ölç.
  const storedLedger = await previousLedger();
  let updated = updateLedger(storedLedger, scanResult.rows, { now: fetchedAt });
  if (updated.pendingKeys.length) {
    const prices = await resolvePrices(updated.pendingKeys);
    if (prices.size) updated = updateLedger(updated.ledger, scanResult.rows, { now: fetchedAt, prices });
  }

  const payload = {
    fetchedAt,
    lastSuccessAt: fetchedAt,
    failedTurns: 0,
    totalCount: scanResult.totalCount,
    marketCounts: scanResult.counts,
    quotes: scanResult.rows.map(({ key, ...row }) => row),
    news,
    ledger: publicLedger(updated.ledger),
  };

  await mkdir(dirname(OUTPUT), { recursive: true });
  await writeFile(OUTPUT, `${JSON.stringify(payload)}\n`, "utf8");
  await writeFile(LEDGER_FILE, JSON.stringify(updated.ledger), "utf8");

  console.log(
    `[snapshot] ${payload.quotes.length} hisse (${Object.keys(payload.marketCounts).length} piyasa), ` +
      `${Object.keys(news).length} sembol haberi, defter ${updated.ledger.entries.length} kayıt · ${new Date(payload.fetchedAt).toISOString()}`,
  );
}

main().catch((error) => {
  console.error(`[snapshot] HATA: ${error.message}`);
  process.exit(1);
});
