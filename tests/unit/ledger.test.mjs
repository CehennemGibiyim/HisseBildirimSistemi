import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DAY_MS,
  KEEP_MS,
  WEEK_MS,
  publicLedger,
  updateLedger,
} from "../../scripts/ledger.mjs";

function row(symbol, changePct, price = 10) {
  return { key: `NASDAQ:${symbol}`, symbol, exchange: "NASDAQ", currency: "USD", market: "america", price, changePct };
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
