import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { marketSession } = require("../../.test-build/session.js");

const at = (iso) => marketSession(new Date(iso));

test("ABD resmî tatilleri 2026: seans kapalı ve 'Resmî tatil' etiketi", () => {
  // 11:00 yerel saat: kış (EST) 16:00Z, yaz (EDT) 15:00Z
  const holidays = [
    ["2026-01-01T16:00:00Z", "Yılbaşı"],
    ["2026-01-19T16:00:00Z", "MLK Günü"],
    ["2026-02-16T16:00:00Z", "Başkanlar Günü"],
    ["2026-04-03T15:00:00Z", "Kutsal Cuma"],
    ["2026-05-25T15:00:00Z", "Anma Günü"],
    ["2026-06-19T15:00:00Z", "Juneteenth"],
    ["2026-07-03T15:00:00Z", "Bağımsızlık Günü (gözlem)"],
    ["2026-09-07T15:00:00Z", "İşçi Bayramı"],
    ["2026-11-26T16:00:00Z", "Şükran Günü"],
    ["2026-12-25T16:00:00Z", "Noel"],
  ];
  for (const [iso, name] of holidays) {
    const s = at(iso);
    assert.equal(s.isOpen, false, `${name} kapalı olmalı`);
    assert.equal(s.label, "Resmî tatil", `${name} etiketi`);
    assert.match(s.nextEvent, /^Açılışa /, `${name} sonraki açılışa saymalı`);
  }
});

test("Şükran Günü 2026 11:00 EST: ertesi gün 09:30'a 22 sa 30 dk", () => {
  const s = at("2026-11-26T16:00:00Z");
  assert.equal(s.nextEvent, "Açılışa 22 sa 30 dk");
});

test("Hafta sonuna düşen tatillerin gözlem günü kuralları", () => {
  // 2028 Yılbaşı cumartesi: telafi yok, 31 Aralık 2027 ve 3 Ocak 2028 açık.
  assert.equal(at("2027-12-31T16:00:00Z").label, "Seans açık");
  assert.equal(at("2028-01-03T16:00:00Z").label, "Seans açık");
  // 2027 Noel cumartesi -> 24 Aralık cuma kapalı (erken kapanış değil).
  assert.equal(at("2027-12-24T16:00:00Z").label, "Resmî tatil");
  // 2027 Juneteenth cumartesi -> 18 Haziran cuma kapalı.
  assert.equal(at("2027-06-18T15:00:00Z").label, "Resmî tatil");
  // 2027 Bağımsızlık pazar -> 5 Temmuz pazartesi kapalı.
  assert.equal(at("2027-07-05T15:00:00Z").label, "Resmî tatil");
});

test("Erken kapanış günleri 13:00'te kapanır", () => {
  const thanksgivingFriday = at("2026-11-27T17:00:00Z"); // 12:00 EST
  assert.equal(thanksgivingFriday.isOpen, true);
  assert.equal(thanksgivingFriday.nextEvent, "Kapanışa 1 sa · erken kapanış 13:00");
  assert.equal(at("2026-11-27T18:00:00Z").label, "Kapanış sonrası"); // 13:00 EST

  const christmasEve = at("2026-12-24T17:00:00Z"); // 12:00 EST
  assert.equal(christmasEve.isOpen, true);
  assert.equal(christmasEve.nextEvent, "Kapanışa 1 sa · erken kapanış 13:00");

  // 3 Temmuz 2026 gözlem günü tatil: erken kapanış değil, tamamen kapalı.
  assert.equal(at("2026-07-03T15:00:00Z").label, "Resmî tatil");
});

test("Normal gün seans evreleri (21 Aralık 2026 Pazartesi, EST)", () => {
  assert.deepEqual(
    { label: at("2026-12-21T08:59:00Z").label, next: at("2026-12-21T08:59:00Z").nextEvent },
    { label: "Seans kapalı", next: "Açılışa 5 sa 31 dk" },
  );
  const pre = at("2026-12-21T09:00:00Z"); // 04:00 EST
  assert.equal(pre.label, "Açılış öncesi");
  assert.equal(pre.nextEvent, "Açılışa 5 sa 30 dk");

  const open = at("2026-12-21T14:30:00Z"); // 09:30 EST
  assert.equal(open.isOpen, true);
  assert.equal(open.label, "Seans açık");
  assert.equal(open.nextEvent, "Kapanışa 6 sa 30 dk");

  assert.equal(at("2026-12-21T21:00:00Z").label, "Kapanış sonrası"); // 16:00 EST

  const evening = at("2026-12-22T01:00:00Z"); // 20:00 EST
  assert.equal(evening.label, "Seans kapalı");
  assert.equal(evening.nextEvent, "Açılışa 13 sa 30 dk");
});

test("Hafta sonu: cumartesi 11:00 EST -> pazartesi açılışına 1 gün 22 sa 30 dk", () => {
  const s = at("2026-12-19T16:00:00Z");
  assert.equal(s.isOpen, false);
  assert.equal(s.label, "Seans kapalı");
  assert.equal(s.nextEvent, "Açılışa 1 gün 22 sa 30 dk");
});

test("Yaz saati başlangıcı (8 Mart 2026): cuma akşamından pazartesi açılışına 60 sa 30 dk", () => {
  // Cuma 20:00 EST (7 Mart 01:00Z) -> Pazartesi 09:30 EDT (13:30Z)
  const s = at("2026-03-07T01:00:00Z");
  assert.equal(s.nextEvent, "Açılışa 2 gün 12 sa 30 dk");
  const monday = at("2026-03-09T13:30:00Z"); // 09:30 EDT
  assert.equal(monday.isOpen, true);
  assert.equal(monday.nextEvent, "Kapanışa 6 sa 30 dk");
});

test("Yaz saati bitişi (1 Kasım 2026): cuma akşamından pazartesi açılışına 62 sa 30 dk", () => {
  // Cuma 20:00 EDT (31 Ekim 00:00Z) -> Pazartesi 09:30 EST (14:30Z)
  const s = at("2026-10-31T00:00:00Z");
  assert.equal(s.nextEvent, "Açılışa 2 gün 14 sa 30 dk");
  const monday = at("2026-11-02T14:30:00Z"); // 09:30 EST
  assert.equal(monday.isOpen, true);
  assert.equal(monday.nextEvent, "Kapanışa 6 sa 30 dk");
});
