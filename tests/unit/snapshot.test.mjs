import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { loadSnapshot } = require("../../.test-build/snapshot.js");
const { serverNow } = require("../../.test-build/clock.js");

const LOCAL_KEY = "nasdaq-radar:snapshot:v1";
const HOUR = 3_600_000;
const MINUTE = 60_000;

const realFetch = globalThis.fetch;

function quote(symbol) {
  return {
    symbol,
    name: `${symbol} Corp`,
    sector: "Technology",
    price: 10,
    changePct: 2,
    changeAbs: 0.2,
    prevClose: 9.8,
    open: 9.9,
    high: 10.1,
    low: 9.7,
    volume: 1000,
    marketCap: 1e9,
  };
}

function snapshot(fetchedAt, symbol, failedTurns = 0) {
  return {
    fetchedAt,
    lastSuccessAt: fetchedAt,
    failedTurns,
    totalCount: 1,
    quotes: [quote(symbol)],
    news: {},
  };
}

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
  };
}

function storeSnapshot(snapshotData) {
  globalThis.window.localStorage.setItem(LOCAL_KEY, JSON.stringify({ snapshot: snapshotData }));
}

function storedSymbol() {
  const raw = globalThis.window.localStorage.getItem(LOCAL_KEY);
  return raw ? JSON.parse(raw).snapshot.quotes[0].symbol : null;
}

function response(body, dateHeader = null) {
  return {
    ok: true,
    status: 200,
    headers: { get: (name) => (name.toLowerCase() === "date" ? dateHeader : null) },
    json: async () => body,
  };
}

/** Kaynak başına yanıt veren sahte fetch; tanımsız kaynak hata verir. */
function mockFetch(sources) {
  globalThis.fetch = async (url) => {
    const target = String(url);
    let key = "bundled";
    if (target.includes("raw.githubusercontent.com")) key = "raw";
    else if (target.includes("raw.githack.com") || target.includes("cdn.jsdelivr.net")) key = "mirror";
    if (!sources[key]) throw new Error(`${key} erişilemez`);
    return response(sources[key].body, sources[key].date ?? null);
  };
}

afterEach(() => {
  globalThis.fetch = realFetch;
  delete globalThis.window;
});

test("raw taze veri verince ayna hiç istenmez ve cihaza yazılır", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  let mirrorCalls = 0;
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("raw.githubusercontent.com")) return response(snapshot(now - MINUTE, "RAW"));
    mirrorCalls++;
    throw new Error("ayna çağrılmamalı");
  };

  const loaded = await loadSnapshot();
  assert.equal(loaded.source, "live");
  assert.equal(loaded.snapshot.quotes[0].symbol, "RAW");
  assert.equal(mirrorCalls, 0);
  assert.equal(storedSymbol(), "RAW");
});

test("raw engellenince ayna kullanılır", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  mockFetch({ mirror: { body: snapshot(now - 2 * MINUTE, "MIR") } });

  const loaded = await loadSnapshot();
  assert.equal(loaded.source, "live");
  assert.equal(loaded.snapshot.quotes[0].symbol, "MIR");
  assert.equal(storedSymbol(), "MIR");
});

test("İki ayna varsa en taze olan (githack) seçilir", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  globalThis.fetch = async (url) => {
    const target = String(url);
    if (target.includes("raw.githubusercontent.com")) throw new Error("raw erişilemez");
    if (target.includes("raw.githack.com")) return response(snapshot(now - 2 * MINUTE, "GHK"));
    return response(snapshot(now - 3 * HOUR, "JSD"));
  };

  const loaded = await loadSnapshot();
  assert.equal(loaded.source, "live");
  assert.equal(loaded.snapshot.quotes[0].symbol, "GHK");
  assert.equal(storedSymbol(), "GHK");
});

test("Ayna 12 saat eski, cihazdaki kayıt daha taze: kayıt seçilir", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  storeSnapshot(snapshot(now - HOUR, "LOCAL"));
  mockFetch({ mirror: { body: snapshot(now - 12 * HOUR, "MIR") } });

  const loaded = await loadSnapshot();
  assert.equal(loaded.source, "cached");
  assert.equal(loaded.snapshot.quotes[0].symbol, "LOCAL");
  assert.equal(loaded.snapshot.fetchedAt, now - HOUR);
  assert.equal(storedSymbol(), "LOCAL", "eski ayna kaydı ezmemeli");
});

test("Ayna cihazdaki kayıttan tazeyse ağ verisi seçilir ve kayıt güncellenir", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  storeSnapshot(snapshot(now - HOUR, "LOCAL"));
  mockFetch({ mirror: { body: snapshot(now - 2 * MINUTE, "MIR") } });

  const loaded = await loadSnapshot();
  assert.equal(loaded.source, "live");
  assert.equal(loaded.snapshot.quotes[0].symbol, "MIR");
  assert.equal(storedSymbol(), "MIR");
});

test("Aynı yaşta daha çok başarısız tur taşıyan kayıt seçilir", async () => {
  const now = Date.now();
  const fetchedAt = now - 5 * MINUTE;

  globalThis.window = { localStorage: memoryStorage() };
  storeSnapshot(snapshot(fetchedAt, "LOCAL", 3));
  mockFetch({ mirror: { body: snapshot(fetchedAt, "MIR", 1) } });
  const keepCached = await loadSnapshot();
  assert.equal(keepCached.source, "cached");
  assert.equal(keepCached.snapshot.quotes[0].symbol, "LOCAL");

  globalThis.window = { localStorage: memoryStorage() };
  storeSnapshot(snapshot(fetchedAt, "LOCAL", 1));
  mockFetch({ mirror: { body: snapshot(fetchedAt, "MIR", 3) } });
  const takeNetwork = await loadSnapshot();
  assert.equal(takeNetwork.source, "live");
  assert.equal(takeNetwork.snapshot.quotes[0].symbol, "MIR");
  assert.equal(storedSymbol(), "MIR");
});

test("Ağ yokken depoyla gelen yedek ile cihaz kaydından tazesi seçilir", async () => {
  const now = Date.now();

  globalThis.window = { localStorage: memoryStorage() };
  storeSnapshot(snapshot(now - HOUR, "LOCAL"));
  mockFetch({ bundled: { body: snapshot(now - 5 * HOUR, "BUND") } });
  const cachedWins = await loadSnapshot();
  assert.equal(cachedWins.source, "cached");
  assert.equal(cachedWins.snapshot.quotes[0].symbol, "LOCAL");

  globalThis.window = { localStorage: memoryStorage() };
  storeSnapshot(snapshot(now - 5 * HOUR, "LOCAL"));
  mockFetch({ bundled: { body: snapshot(now - HOUR, "BUND") } });
  const bundledWins = await loadSnapshot();
  assert.equal(bundledWins.source, "bundled");
  assert.equal(bundledWins.snapshot.quotes[0].symbol, "BUND");
});

test("Hiçbir kaynak yoksa ve kayıt yoksa null döner", async () => {
  globalThis.window = { localStorage: memoryStorage() };
  mockFetch({});
  assert.equal(await loadSnapshot(), null);
});

test("Yükleme sırasında sunucu saati HTTP Date başlığından alınır (dosya 12 saat eski olsa da)", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  mockFetch({
    raw: {
      body: snapshot(now - 12 * HOUR, "RAW"),
      date: new Date(now).toUTCString(),
    },
  });

  await loadSnapshot();
  assert.ok(
    Math.abs(serverNow() - now) < 2_000,
    `sunucu saati güncel olmalı, fark ${Math.round((serverNow() - now) / 1000)} sn`,
  );
});

test("Eski anlık görüntüde exchange yoksa NASDAQ kabul edilir", async () => {
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  mockFetch({ raw: { body: snapshot(now - MINUTE, "RAW") } });

  const loaded = await loadSnapshot();
  assert.equal(loaded.snapshot.quotes[0].exchange, "NASDAQ");
});

test("Piyasa filtresi seçilen ülke piyasasını süzer, sayaçları ve toplamı döndürür", () => {
  const { buildSnapshotMarket } = require("../../.test-build/snapshot.js");
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  const snap = {
    fetchedAt: now,
    totalCount: 3,
    marketCounts: { america: 2, turkey: 1 },
    quotes: [
      { ...quote("NAS"), exchange: "NASDAQ", market: "america", currency: "USD" },
      { ...quote("NYS"), exchange: "NYSE", market: "america", currency: "USD" },
      { ...quote("THY"), exchange: "BIST", market: "turkey", currency: "TRY" },
    ],
    news: {},
  };

  const all = buildSnapshotMarket(snap, 20, "day", "ALL");
  assert.equal(all.market.exchange, "ALL");
  assert.equal(all.market.totalScanned, 3);
  assert.equal(all.market.quotes.length, 3);
  assert.deepEqual(all.market.exchanges, [
    { code: "ALL", count: 3 },
    { code: "america", count: 2 },
    { code: "turkey", count: 1 },
  ]);

  const turkey = buildSnapshotMarket(snap, 20, "day", "turkey");
  assert.equal(turkey.market.exchange, "turkey");
  assert.equal(turkey.market.totalScanned, 1);
  assert.equal(turkey.market.quotes.length, 1);
  assert.equal(turkey.market.quotes[0].symbol, "THY");
  assert.equal(turkey.market.quotes[0].key, "BIST:THY");
  assert.equal(turkey.market.quotes[0].currency, "TRY");
});

test("Aynı kod farklı borsalarda ayrı kayıt olur; bilinmeyen piyasa da seçiciye eklenir", () => {
  const { buildSnapshotMarket } = require("../../.test-build/snapshot.js");
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  const snap = {
    fetchedAt: now,
    totalCount: 4,
    marketCounts: { america: 2, turkey: 1 },
    quotes: [
      { ...quote("ABC"), exchange: "NASDAQ", market: "america" },
      { ...quote("ABC"), exchange: "BIST", market: "turkey" },
      { ...quote("XYZ"), exchange: "BATS", market: "bilinmeyen" },
      // Aynı borsa + kod ikinci kez gelirse tek kayıt tutulur.
      { ...quote("ABC"), exchange: "NASDAQ", market: "america" },
    ],
    news: {},
  };

  const all = buildSnapshotMarket(snap, 20, "day", "ALL");
  assert.equal(all.market.quotes.length, 3);
  assert.deepEqual(
    all.market.quotes.map((row) => row.key).sort(),
    ["BATS:XYZ", "BIST:ABC", "NASDAQ:ABC"],
  );
  assert.deepEqual(all.market.exchanges, [
    { code: "ALL", count: 4 },
    { code: "america", count: 2 },
    { code: "turkey", count: 1 },
    { code: "bilinmeyen", count: 1 },
  ]);

  const turkey = buildSnapshotMarket(snap, 20, "day", "turkey");
  assert.deepEqual(turkey.market.quotes.map((row) => row.key), ["BIST:ABC"]);
});

test("Haberler borsa:sembol anahtarıyla yalnızca doğru borsadaki sinyale bağlanır", () => {
  const { buildSnapshotMarket } = require("../../.test-build/snapshot.js");
  const now = Date.now();
  globalThis.window = { localStorage: memoryStorage() };
  const snap = {
    fetchedAt: now,
    totalCount: 2,
    quotes: [
      { ...quote("ABC"), exchange: "NASDAQ", market: "america", changePct: 25 },
      { ...quote("ABC"), exchange: "BIST", market: "turkey", changePct: 25 },
    ],
    news: {
      "NASDAQ:ABC": [
        { title: "ABC shares jump on strong results", link: "https://example.com/abc", publisher: "Test", publishedAt: now },
      ],
    },
  };

  const all = buildSnapshotMarket(snap, 20, "day", "ALL");
  const us = all.market.signals.find((signal) => signal.key === "NASDAQ:ABC");
  const tr = all.market.signals.find((signal) => signal.key === "BIST:ABC");
  assert.ok(us && tr, "iki sinyal de üretilmeli");
  assert.equal(us.headline?.title, "ABC shares jump on strong results");
  assert.equal(tr.headline, null);
});
