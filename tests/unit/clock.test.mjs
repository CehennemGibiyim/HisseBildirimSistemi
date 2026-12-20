import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const CLOCK_PATH = fileURLToPath(new URL("../../.test-build/clock.js", import.meta.url));
const CLOCK_KEY = "nasdaq-radar:clock:v1";
const HOUR = 3_600_000;

const realNow = Date.now;

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    dump: () => Object.fromEntries(map),
  };
}

/** Sahte cihaz saatiyle temiz bir clock modülü yükler. */
function freshClock(deviceNow, storage = memoryStorage()) {
  globalThis.window = { localStorage: storage };
  Date.now = () => deviceNow;
  delete require.cache[CLOCK_PATH];
  const clock = require(CLOCK_PATH);
  return { clock, storage };
}

afterEach(() => {
  Date.now = realNow;
  delete globalThis.window;
  delete require.cache[CLOCK_PATH];
});

test("Cihaz saati 3 saat geri: HTTP Date başlığıyla sunucu saati doğru bulunur", () => {
  const trueNow = realNow();
  const wrongDeviceNow = trueNow - 3 * HOUR;
  const { clock, storage } = freshClock(wrongDeviceNow);
  assert.equal(clock.serverNow(), wrongDeviceNow, "düzeltme öncesi cihaz saatini görmeli");

  clock.syncServerClock(new Date(trueNow).toUTCString(), trueNow - 5 * 60_000, wrongDeviceNow);
  assert.ok(Math.abs(clock.serverNow() - trueNow) < 2_000, "sunucu saati gerçek zamana yakın olmalı");
  const saved = Number(storage.dump()[CLOCK_KEY]);
  assert.ok(Math.abs(saved - 3 * HOUR) < 2_000, `kayıtlı fark ~3 sa olmalı (${saved})`);
});

test("Ayna 12 saat eski olsa da HTTP Date başlığı saati kaydırmaz", () => {
  const trueNow = realNow();
  const wrongDeviceNow = trueNow - 3 * HOUR;
  const staleFileTime = trueNow - 12 * HOUR;
  const { clock } = freshClock(wrongDeviceNow);

  clock.syncServerClock(new Date(trueNow).toUTCString(), staleFileTime, wrongDeviceNow);
  const server = clock.serverNow();
  assert.ok(Math.abs(server - trueNow) < 2_000, "başlık güncel saati vermeli");
  assert.ok(Math.abs(server - staleFileTime) > 11 * HOUR, "dosya saati saat için kullanılmamalı");
});

test("HTTP Date başlığı yoksa dosya zamanı (serverTime/fetchedAt) kullanılır", () => {
  const trueNow = realNow();
  const wrongDeviceNow = trueNow - 3 * HOUR;
  const fileTime = trueNow - 90_000;
  const { clock } = freshClock(wrongDeviceNow);

  clock.syncServerClock(null, fileTime, wrongDeviceNow);
  assert.ok(Math.abs(clock.serverNow() - fileTime) < 2_000, "sunucu zamanı dosya zamanına eşitlenmeli");
});

test("Geçersiz başlık ve sıfır dosya zamanı mevcut farkı bozmaz", () => {
  const trueNow = realNow();
  const wrongDeviceNow = trueNow - 3 * HOUR;
  const { clock } = freshClock(wrongDeviceNow);
  clock.syncServerClock(new Date(trueNow).toUTCString(), trueNow, wrongDeviceNow);
  const before = clock.serverNow();

  clock.syncServerClock("bozuk tarih", Number.NaN, wrongDeviceNow);
  clock.syncServerClock(null, 0, wrongDeviceNow);
  assert.equal(clock.serverNow(), before);
});

test("Kayıtlı fark yeni yüklemede kullanılır (çevrimdışı açılış)", () => {
  const trueNow = realNow();
  const wrongDeviceNow = trueNow - 3 * HOUR;
  const fileTime = trueNow - 90_000;
  const first = freshClock(wrongDeviceNow);
  first.clock.syncServerClock(null, fileTime, wrongDeviceNow);
  const saved = first.storage.dump();
  assert.ok(saved[CLOCK_KEY], "fark localStorage'a yazılmalı");

  // Yeni sayfa yüklemesi: cihaz saati hâlâ 3 saat geri, ağ yok.
  const second = freshClock(wrongDeviceNow, memoryStorage(saved));
  assert.ok(
    Math.abs(second.clock.serverNow() - fileTime) < 1_000,
    "kayıtlı farkla sunucu zamanı yeniden kurulmalı",
  );
});
