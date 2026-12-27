import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAY_MS,
  KEEP_MS,
  WEEK_MS,
  publicLedger,
  updateLedger,
} from "../../scripts/ledger.mjs";

function row(symbol, changePct, price = 10, extra = {}) {
  return {
    key: `NASDAQ:${symbol}`,
    symbol,
    name: symbol,
    exchange: "NASDAQ",
    currency: "USD",
    market: "america",
    price,
    changePct,
    volume: 1_000_000,
    ...extra,
  };
}

const T0 = Date.parse("2026-12-23T15:00:00Z");

test("eşiği aşan hisseleri kaydeder, aynı gün ikinci kez kaydetmez", () => {
  const rows = [row("AAA", 25, 10), row("BBB", 12, 20)];
  const first = updateLedger(null, rows, { now: T0 });
  assert.equal(first.ledger.entries.length, 1);
  assert.equal(first.ledger.entries[0].symbol, "AAA");
  assert.equal(first.ledger.entries[0].dayPct, null);

  const second = updateLedger(first.ledger, rows, { now: T0 + 2 * 60_000 });
  assert.equal(second.ledger.entries.length, 1);
});

test("sonraki gün ve sonraki hafta getirisini ölçer", () => {
  const created = updateLedger(null, [row("AAA", 25, 10)], { now: T0 });

  // 24 saatten önce ölçüm yapılmaz.
  const early = updateLedger(created.ledger, [], { now: T0 + DAY_MS - 60_000, prices: new Map([["NASDAQ:AAA", 12]]) });
  assert.equal(early.ledger.entries[0].dayPct, null);

  // 24 saat sonra: 10 -> 12 = +%20.
  const day = updateLedger(early.ledger, [], { now: T0 + DAY_MS, prices: new Map([["NASDAQ:AAA", 12]]) });
  assert.equal(day.ledger.entries[0].dayPct, 20);
  assert.equal(day.ledger.entries[0].weekPct, null);

  // 7 gün sonra: 10 -> 9 = -%10. Gün ölçümü değişmez.
  const week = updateLedger(day.ledger, [], { now: T0 + WEEK_MS, prices: new Map([["NASDAQ:AAA", 9]]) });
  assert.equal(week.ledger.entries[0].dayPct, 20);
  assert.equal(week.ledger.entries[0].weekPct, -10);
});

test("taranan satırdaki fiyat fiyat haritasından önce kullanılır", () => {
  const created = updateLedger(null, [row("AAA", 30, 10)], { now: T0 });
  const next = updateLedger(created.ledger, [row("AAA", 4, 11)], { now: T0 + DAY_MS });
  assert.equal(next.ledger.entries[0].dayPct, 10);
  assert.deepEqual(next.pendingKeys, []);
});

test("fiyatı bulunamayan vadeli kayıt beklemede kalır", () => {
  const created = updateLedger(null, [row("AAA", 25, 10)], { now: T0 });
  const due = updateLedger(created.ledger, [], { now: T0 + DAY_MS });
  assert.equal(due.ledger.entries[0].dayPct, null);
  assert.deepEqual(due.pendingKeys, ["NASDAQ:AAA"]);
});

test("istatistik: ortalama, medyan ve isabet oranı", () => {
  let ledger = null;
  for (const symbol of ["AAA", "BBB", "CCC"]) {
    const made = updateLedger(ledger, [row(symbol, 30, 10)], { now: T0 });
    ledger = made.ledger;
  }
  // Sonuçlar: +20, +10, -5.
  const measured = updateLedger(
    ledger,
    [],
    {
      now: T0 + DAY_MS,
      prices: new Map([
        ["NASDAQ:AAA", 12],
        ["NASDAQ:BBB", 11],
        ["NASDAQ:CCC", 9.5],
      ]),
    },
  );
  const summary = publicLedger(measured.ledger);
  assert.equal(summary.total, 3);
  assert.equal(summary.day.count, 3);
  assert.equal(summary.day.avgPct, 8.33);
  assert.equal(summary.day.medianPct, 10);
  assert.equal(summary.day.hitRatePct, 66.7);
  assert.equal(summary.week.count, 0);
});

test("yüzde yüz ve üzeri hareket deftere girmez, sınırın altı girer", () => {
  const made = updateLedger(null, [row("AAA", 150, 10), row("BBB", 100, 10), row("CCC", 99.99, 10)], { now: T0 });
  assert.deepEqual(made.ledger.entries.map((entry) => entry.symbol), ["CCC"]);
});

test("kendi ortalamasına göre hacmi çok düşük satır girmez", () => {
  const rows = [
    row("DRY", 30, 10, { relVolume: 0.04 }),
    row("AVGOK", 30, 10, { relVolume: 1.2 }),
    row("NODATA", 30, 10, { relVolume: 0 }),
    row("NOFIELD", 30, 10),
  ];
  const made = updateLedger(null, rows, { now: T0 });
  assert.deepEqual(made.ledger.entries.map((entry) => entry.symbol), ["AVGOK", "NODATA", "NOFIELD"]);
});

test("ince piyasa ve tezgah üstü satırlar deftere girmez", () => {
  const rows = [
    row("THIN", 30, 10, { volume: 125 }),
    row("NOSCAN", 30, 10, { volume: 0 }),
    row("OTC1", 30, 10, { exchange: "OTC", key: "OTC:OTC1" }),
    row("GOOD", 30, 10),
  ];
  const made = updateLedger(null, rows, { now: T0 });
  assert.deepEqual(made.ledger.entries.map((entry) => entry.symbol), ["GOOD"]);
});

test("aynı şirketin ikinci borsa kaydı girmez, en yüksek cirolu liste tutulur", () => {
  const rows = [
    row("0GP7", 95, 2.03, { key: "LSE:0GP7", exchange: "LSE", name: "Medivir AB", volume: 30_284 }),
    row("MVIR", 86.5, 1.99, { key: "OMXSTO:MVIR", exchange: "OMXSTO", name: "Medivir AB", volume: 25_892_424 }),
  ];
  const made = updateLedger(null, rows, { now: T0 });
  assert.equal(made.ledger.entries.length, 1);
  assert.equal(made.ledger.entries[0].key, "OMXSTO:MVIR");
});

test("defterde kalmış saçma kayıtlar sonraki turda temizlenir", () => {
  const base = {
    day: "2026-12-23",
    firedAt: T0,
    price: 10,
    changePct: 25,
    dayPct: null,
    weekPct: null,
    currency: "USD",
    market: "america",
  };
  const stored = {
    updatedAt: T0,
    minChange: 20,
    entries: [
      { ...base, key: "LSE:0Q42", symbol: "0Q42", name: "Digital Network S.A", exchange: "LSE", changePct: 2522.94 },
      { ...base, key: "OTC:UPZPF", symbol: "UPZPF", name: "Unipol Gruppo", exchange: "OTC", changePct: 30 },
      { ...base, key: "LSE:0GP7", symbol: "0GP7", name: "Medivir AB", exchange: "LSE", changePct: 95 },
      { ...base, key: "OMXSTO:MVIR", symbol: "MVIR", name: "Medivir AB", exchange: "OMXSTO", changePct: 86.5 },
      { ...base, key: "NASDAQ:GOOD", symbol: "GOOD", name: "Good Corp", exchange: "NASDAQ", changePct: 22 },
    ],
  };
  const made = updateLedger(stored, [], { now: T0 + 60_000 });
  assert.deepEqual(made.ledger.entries.map((entry) => entry.key), ["LSE:0GP7", "NASDAQ:GOOD"]);
});

test("fiyatı bulunamayan kayıt ölçülemedi olarak işaretlenir", () => {
  const created = updateLedger(null, [row("AAA", 25, 10)], { now: T0 });

  // Ek süre dolmadan hâlâ bekliyor sayılır ve fiyat yeniden sorulur.
  const waiting = updateLedger(created.ledger, [], { now: T0 + DAY_MS + 60_000 });
  assert.equal(waiting.ledger.entries[0].dayMissed, false);
  assert.deepEqual(waiting.pendingKeys, ["NASDAQ:AAA"]);

  // Vade + 12 saat sonra: ölçülemedi, bir daha sorulmaz, getiri uydurulmaz.
  const missed = updateLedger(waiting.ledger, [], { now: T0 + DAY_MS + 12 * 3_600_000 });
  assert.equal(missed.ledger.entries[0].dayMissed, true);
  assert.equal(missed.ledger.entries[0].dayPct, null);
  assert.deepEqual(missed.pendingKeys, []);

  // Sonraki turda da işaret kalır.
  const later = updateLedger(missed.ledger, [], { now: T0 + WEEK_MS + 12 * 3_600_000 });
  assert.equal(later.ledger.entries[0].dayMissed, true);
  assert.equal(later.ledger.entries[0].weekMissed, true);
  assert.deepEqual(later.pendingKeys, []);
});

test("ölçülemeyen kayıt isabet oranına ve ortalamaya girmez, ayrı sayılır", () => {
  const created = updateLedger(null, [row("AAA", 25, 10), row("BBB", 26, 10)], { now: T0 });
  const measured = updateLedger(created.ledger, [row("BBB", 1, 13)], {
    now: T0 + DAY_MS + 12 * 3_600_000,
  });
  const summary = publicLedger(measured.ledger);
  assert.equal(summary.day.count, 1);
  assert.equal(summary.day.avgPct, 30);
  assert.equal(summary.day.hitRatePct, 100);
  assert.equal(summary.day.missed, 1);
  assert.equal(summary.week.missed, 0);
});

test("eski kayıtlar atılır, özet en yeni 60 kaydı gönderir", () => {
  const created = updateLedger(null, [row("AAA", 25, 10)], { now: T0 });
  const old = updateLedger(created.ledger, [], { now: T0 + KEEP_MS + 1 });
  assert.equal(old.ledger.entries.length, 0);

  let ledger = null;
  for (let i = 0; i < 70; i++) {
    ledger = updateLedger(ledger, [row(`S${i}`, 25, 10)], { now: T0 + i * 3_600_000 }).ledger;
  }
  const summary = publicLedger(ledger);
  assert.equal(summary.total, 70);
  assert.equal(summary.entries.length, 60);
  assert.equal(summary.entries[0].symbol, "S69");
});
