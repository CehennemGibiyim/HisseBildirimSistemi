import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  SCAN_FAIL_WARN_MS,
  SCAN_FAIL_WARN_TURNS,
  getScanHealth,
  healthOf,
  isNewerScan,
  isScanFailing,
  reportScanHealth,
  setScanHealth,
  subscribeScanHealth,
} = require("../../.test-build/scan-health.js");

const MINUTE = 60_000;
const now = 1_800_000_000_000;

test("Eşikler: 3 ardışık başarısız tur ve 10 dakika", () => {
  assert.equal(SCAN_FAIL_WARN_TURNS, 3);
  assert.equal(SCAN_FAIL_WARN_MS, 10 * MINUTE);
});

test("healthOf: eski dosyada alanlar yoksa fetchedAt ve 0'a düşer", () => {
  assert.deepEqual(healthOf({ fetchedAt: 1000 }), { lastSuccessAt: 1000, failedTurns: 0 });
  assert.deepEqual(healthOf({ fetchedAt: 1000, lastSuccessAt: 500, failedTurns: 4 }), {
    lastSuccessAt: 500,
    failedTurns: 4,
  });
});

test("healthOf: bozuk değerleri temizler, eksik fetchedAt için yedek zaman kullanılır", () => {
  assert.deepEqual(healthOf({ fetchedAt: "abc" }, 777), { lastSuccessAt: 777, failedTurns: 0 });
  assert.deepEqual(healthOf({ fetchedAt: 1000, lastSuccessAt: -5, failedTurns: -2 }), {
    lastSuccessAt: 1000,
    failedTurns: 0,
  });
  assert.deepEqual(healthOf({ fetchedAt: "1000", lastSuccessAt: "0", failedTurns: "2.9" }), {
    lastSuccessAt: 1000,
    failedTurns: 2,
  });
  assert.deepEqual(healthOf({ fetchedAt: 1000, failedTurns: "çok" }), { lastSuccessAt: 1000, failedTurns: 0 });
});

test("isNewerScan: daha yeni fetchedAt her zaman kazanır", () => {
  assert.equal(isNewerScan({ fetchedAt: 2000, failedTurns: 0 }, { fetchedAt: 1000, failedTurns: 5 }), true);
  assert.equal(isNewerScan({ fetchedAt: 1000, failedTurns: 5 }, { fetchedAt: 2000, failedTurns: 0 }), false);
});

test("isNewerScan: aynı yaşta daha çok başarısız tur taşıyan kazanır, eşitlikte gelen veri", () => {
  assert.equal(isNewerScan({ fetchedAt: 1000, failedTurns: 3 }, { fetchedAt: 1000, failedTurns: 2 }), true);
  assert.equal(isNewerScan({ fetchedAt: 1000, failedTurns: 2 }, { fetchedAt: 1000, failedTurns: 3 }), false);
  assert.equal(isNewerScan({ fetchedAt: 1000, failedTurns: 3 }, { fetchedAt: 1000, failedTurns: 3 }), true);
  assert.equal(isNewerScan({ fetchedAt: 1000 }, { fetchedAt: 1000, failedTurns: 1 }), false);
  assert.equal(isNewerScan({ fetchedAt: 1000, failedTurns: 1 }, { fetchedAt: 1000 }), true);
});

test("isScanFailing: uyarı yalnızca 3 tur ya da başarısızlıkla birlikte 10 dakikada yanar", () => {
  assert.equal(isScanFailing(now - 60 * MINUTE, 0, now), false, "başarısız tur yoksa uyarı yok");
  assert.equal(isScanFailing(now - 9 * MINUTE - 59_000, 1, now), false, "eşiğin altı");
  assert.equal(isScanFailing(now - 10 * MINUTE, 1, now), true, "başarısız tur + 10 dakika");
  assert.equal(isScanFailing(now - 25 * MINUTE, 2, now), true);
  assert.equal(isScanFailing(now, 3, now), true, "3 ardışık başarısız tur anında uyarır");
  assert.equal(isScanFailing(now, 2, now), false);
  assert.equal(isScanFailing(now + 5 * MINUTE, 1, now), false, "ileri saat farkı negatif yaşa dönüşmez");
});

test("reportScanHealth: sağlık durumunu yayınlar ve aboneyi bilgilendirir", () => {
  let calls = 0;
  const unsubscribe = subscribeScanHealth(() => calls++);
  try {
    reportScanHealth({ fetchedAt: 5000, lastSuccessAt: 4000, failedTurns: 2 });
    assert.deepEqual(getScanHealth(), { lastSuccessAt: 4000, failedTurns: 2, dataTime: 5000 });
    assert.equal(calls, 1);

    reportScanHealth({ fetchedAt: 6000 });
    assert.deepEqual(getScanHealth(), { lastSuccessAt: 6000, failedTurns: 0, dataTime: 6000 });
    assert.equal(calls, 2);
  } finally {
    unsubscribe();
  }
  reportScanHealth({ fetchedAt: 7000 });
  assert.equal(calls, 2, "abonelik bırakılınca haber verilmez");
});

test("setScanHealth doğrudan değer atar", () => {
  setScanHealth({ lastSuccessAt: 10, failedTurns: 1, dataTime: 20 });
  assert.deepEqual(getScanHealth(), { lastSuccessAt: 10, failedTurns: 1, dataTime: 20 });
});

test("Akış: başarısız tur sayacı artınca uyarı yanar, başarılı tur söndürür", () => {
  const { buildSnapshotMarket } = require("../../.test-build/snapshot.js");
  const base = {
    fetchedAt: now - 5 * MINUTE,
    totalCount: 1,
    quotes: [
      {
        symbol: "AAA",
        name: "Alpha",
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
      },
    ],
    news: {},
  };

  for (let turn = 1; turn <= 3; turn++) {
    const health = { ...base, lastSuccessAt: now - 5 * MINUTE, failedTurns: turn };
    buildSnapshotMarket(health, 20, "day");
    assert.equal(getScanHealth().failedTurns, turn);
    assert.equal(
      isScanFailing(getScanHealth().lastSuccessAt, getScanHealth().failedTurns, now),
      turn >= 3,
      `${turn}. başarısız tur`,
    );
  }

  buildSnapshotMarket({ ...base, fetchedAt: now, lastSuccessAt: now, failedTurns: 0 }, 20, "day");
  assert.deepEqual(getScanHealth(), { lastSuccessAt: now, failedTurns: 0, dataTime: now });
  assert.equal(isScanFailing(getScanHealth().lastSuccessAt, getScanHealth().failedTurns, now), false);
});
