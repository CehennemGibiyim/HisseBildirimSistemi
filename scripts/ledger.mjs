/**
 * Sinyal isabet defteri.
 * Günlük %20 ve üzeri artış gösteren hisseleri gün başına bir kez kaydeder; sonraki gün
 * (24 saat sonraki ilk tarama fiyatı) ve sonraki hafta (7 gün sonraki ilk tarama fiyatı)
 * getirisini ölçer. Kayıtlar veri dalında `ledger.json` olarak tutulur.
 */

export const LEDGER_MIN_CHANGE = 20;
/** %100 ve üzeri hareket deftere girmez: fiyat iki katına çıkmışsa bölünme ya da hatalı fiyat olur. */
export const LEDGER_MAX_CHANGE = 100;
/** Tur hacmi bu sayının altındaki satır ince piyasa sayılır ve deftere girmez. */
export const LEDGER_MIN_VOLUME = 1000;
/**
 * Kendi 10 günlük ortalamasına göre hacim: para biriminden bağımsız tek likidite ölçüsü.
 * Değer 0 ya da yoksa ölçüm bilinmiyor sayılır ve satır elenmez.
 */
export const LEDGER_MIN_REL_VOLUME = 0.05;
/** Tezgah üstü fiyatlar gerçek borsa kotasyonu değil; deftere girmez. */
export const LEDGER_BLOCKED_EXCHANGES = ["OTC"];
export const DAY_MS = 24 * 3_600_000;
export const WEEK_MS = 7 * DAY_MS;
/** Kayıtlar en fazla 10 gün tutulur; haftalık ölçüm 7. günde tamamlanır. */
export const KEEP_MS = 10 * DAY_MS;
/**
 * Vade geçtikten sonra fiyat bu süre boyunca bulunamazsa ölçüm "ölçülemedi" sayılır.
 * Böylece kayıt sessizce silinmez ve isabet oranı yalnız ölçülen sinyallerden hesaplanır.
 */
export const MEASURE_GRACE_MS = 12 * 3_600_000;
export const MAX_ENTRIES = 4000;
/** Panele gönderilen son kayıt sayısı. */
export const PUBLIC_ENTRIES = 60;

const round = (value, digits) => Number(value.toFixed(digits));

function numOrNull(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Sinyal günü New York takvimine göre belirlenir; aynı hisse aynı gün bir kez kaydedilir. */
export function newYorkDay(ts) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ts));
}

/** Aynı şirketi farklı borsalarda tek kayda indirmek için adı sadeleştirir. */
export function companyId(entry) {
  const name = String(entry.name ?? entry.symbol ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return name || String(entry.symbol ?? "").toUpperCase();
}

/**
 * Satır deftere girebilir mi?
 * Eşiğin altı, %100 üzeri aşırı hareket, tezgah üstü ve ince piyasa listeleri elenir.
 */
export function ledgerEligible(row) {
  if (!(row.price > 0)) return false;
  if (!(row.changePct >= LEDGER_MIN_CHANGE)) return false;
  if (!(row.changePct < LEDGER_MAX_CHANGE)) return false;
  if (LEDGER_BLOCKED_EXCHANGES.includes(String(row.exchange ?? "").toUpperCase())) return false;
  if (!(Number(row.volume) >= LEDGER_MIN_VOLUME)) return false;
  const relVolume = Number(row.relVolume);
  if (Number.isFinite(relVolume) && relVolume > 0 && relVolume < LEDGER_MIN_REL_VOLUME) return false;
  return true;
}

/**
 * Defterdeki saçma kayıtları ayıklar: %100 üzeri hareket, tezgah üstü satır ve
 * aynı şirketin aynı günkü ikinci borsa kaydı silinir. İlk kayıt tutulur.
 */
function cleanEntries(entries) {
  const kept = [];
  const seen = new Set();
  for (const entry of [...entries].sort((a, b) => a.firedAt - b.firedAt)) {
    if (!(entry.changePct < LEDGER_MAX_CHANGE)) continue;
    if (LEDGER_BLOCKED_EXCHANGES.includes(String(entry.exchange ?? "").toUpperCase())) continue;
    const id = `${companyId(entry)}|${entry.day}`;
    if (seen.has(id)) continue;
    seen.add(id);
    kept.push(entry);
  }
  return kept;
}

function changeOf(price, base) {
  if (!Number.isFinite(price) || !Number.isFinite(base) || base <= 0 || price <= 0) return null;
  return round(((price - base) / base) * 100, 2);
}

export function emptyLedger() {
  return { updatedAt: 0, minChange: LEDGER_MIN_CHANGE, entries: [] };
}

/** Eksik ya da bozuk defteri güvenli biçime getirir. */
export function normalizeLedger(raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.entries)) return emptyLedger();
  const entries = [];
  for (const item of raw.entries) {
    if (!item || typeof item.key !== "string" || typeof item.symbol !== "string") continue;
    if (!Number.isFinite(item.firedAt) || !(item.price > 0) || !Number.isFinite(item.changePct)) continue;
    entries.push({
      key: item.key,
      symbol: item.symbol,
      name: typeof item.name === "string" ? item.name : item.symbol,
      exchange: typeof item.exchange === "string" ? item.exchange : "",
      currency: typeof item.currency === "string" ? item.currency : "USD",
      market: typeof item.market === "string" ? item.market : "",
      day: typeof item.day === "string" && item.day ? item.day : newYorkDay(item.firedAt),
      firedAt: item.firedAt,
      price: item.price,
      changePct: item.changePct,
      dayPct: numOrNull(item.dayPct),
      weekPct: numOrNull(item.weekPct),
      dayMissed: item.dayMissed === true,
      weekMissed: item.weekMissed === true,
    });
  }
  return { updatedAt: Number(raw.updatedAt) || 0, minChange: LEDGER_MIN_CHANGE, entries };
}

/** missed: fiyatı bulunamayan (ölçülemedi) kayıt sayısı. */
function outcomeStat(entries, pctOf, missedOf) {
  const values = entries.map(pctOf).filter((value) => typeof value === "number" && Number.isFinite(value));
  const missed = entries.filter(missedOf).length;
  if (!values.length) return { count: 0, avgPct: 0, medianPct: 0, hitRatePct: 0, missed };
  const sorted = [...values].sort((a, b) => a - b);
  const total = values.reduce((sum, value) => sum + value, 0);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  // İsabet: getirisi sıfırın üzerinde kalan sinyallerin yüzdesi.
  const hits = values.filter((value) => value > 0).length;
  return {
    count: values.length,
    avgPct: round(total / values.length, 2),
    medianPct: round(median, 2),
    hitRatePct: round((hits / values.length) * 100, 1),
    missed,
  };
}

export function buildStats(entries) {
  return {
    // Ölçülemeyen kayıtlar ortalamaya ve isabet oranına girmez; ayrı sayılır.
    day: outcomeStat(entries, (entry) => entry.dayPct, (entry) => entry.dayMissed === true),
    week: outcomeStat(entries, (entry) => entry.weekPct, (entry) => entry.weekMissed === true),
  };
}

/**
 * Defteri bir tarama turu ilerletir.
 * rows: taranan satırlar (key, price, changePct…), prices: sembol için dışarıdan bulunan fiyatlar.
 * Dönüş: güncel defter ve fiyatı henüz bulunamayan vadeli kayıtların anahtarları.
 */
export function updateLedger(existingRaw, rows, { now, prices = new Map() } = {}) {
  const ledger = normalizeLedger(existingRaw);
  const entries = ledger.entries;
  const day = newYorkDay(now);

  // 0) Defterde kalmış saçma kayıtları temizle (eski sürümün yazdıkları).
  const clean = cleanEntries(entries);
  entries.length = 0;
  entries.push(...clean);

  // 1) Bu turda eşiği aşan yeni sinyalleri kaydet.
  // Aynı hisse ve aynı şirket gün içinde bir kez girer; en yüksek cirolu liste tutulur.
  const seen = new Set(entries.map((entry) => `${entry.key}|${entry.day}`));
  const seenCompany = new Set(entries.map((entry) => `${companyId(entry)}|${entry.day}`));
  const candidates = rows
    .filter(ledgerEligible)
    .sort((a, b) => b.price * Number(b.volume) - a.price * Number(a.volume));
  for (const row of candidates) {
    const key = row.key ?? `${row.exchange}:${row.symbol}`;
    const id = `${key}|${day}`;
    const company = `${companyId({ name: row.name, symbol: row.symbol })}|${day}`;
    if (seen.has(id) || seenCompany.has(company)) continue;
    seen.add(id);
    seenCompany.add(company);
    entries.push({
      key,
      symbol: row.symbol,
      name: row.name ?? row.symbol,
      exchange: row.exchange ?? "",
      currency: row.currency ?? "USD",
      market: row.market ?? "",
      day,
      firedAt: now,
      price: row.price,
      changePct: round(row.changePct, 2),
      dayPct: null,
      weekPct: null,
      dayMissed: false,
      weekMissed: false,
    });
  }

  // 2) Vadeleri gelen sinyallerin getirisini ölç.
  const rowPrices = new Map();
  for (const row of rows) {
    if (row.price > 0) rowPrices.set(row.key ?? `${row.exchange}:${row.symbol}`, row.price);
  }
  const pending = new Set();
  for (const entry of entries) {
    const age = now - entry.firedAt;
    const dayDue = entry.dayPct === null && !entry.dayMissed && age >= DAY_MS;
    const weekDue = entry.weekPct === null && !entry.weekMissed && age >= WEEK_MS;
    if (!dayDue && !weekDue) continue;
    const price = rowPrices.get(entry.key) ?? prices.get(entry.key);
    if (Number.isFinite(price) && price > 0) {
      if (dayDue) entry.dayPct = changeOf(price, entry.price);
      if (weekDue) entry.weekPct = changeOf(price, entry.price);
      continue;
    }
    // Fiyat yok: vade + ek süre geçtiyse ölçülemedi olarak işaretlenir, bir daha sorulmaz.
    let waiting = false;
    if (dayDue) {
      if (age >= DAY_MS + MEASURE_GRACE_MS) entry.dayMissed = true;
      else waiting = true;
    }
    if (weekDue) {
      if (age >= WEEK_MS + MEASURE_GRACE_MS) entry.weekMissed = true;
      else waiting = true;
    }
    if (waiting) pending.add(entry.key);
  }

  // 3) Eski kayıtları at, en yeni kaydı başta tut, sayıyı sınırla.
  const kept = entries
    .filter((entry) => now - entry.firedAt <= KEEP_MS)
    .sort((a, b) => b.firedAt - a.firedAt)
    .slice(0, MAX_ENTRIES);

  const fresh = { updatedAt: now, minChange: LEDGER_MIN_CHANGE, entries: kept };
  return { ledger: fresh, pendingKeys: [...pending] };
}

/** market.json içine gömülen özet: istatistikler + son kayıtlar. */
export function publicLedger(ledger) {
  const entries = ledger.entries ?? [];
  const stats = buildStats(entries);
  return {
    updatedAt: ledger.updatedAt ?? 0,
    minChange: LEDGER_MIN_CHANGE,
    total: entries.length,
    day: stats.day,
    week: stats.week,
    entries: entries.slice(0, PUBLIC_ENTRIES).map(({ key, symbol, name, exchange, currency, market, day, firedAt, price, changePct, dayPct, weekPct, dayMissed, weekMissed }) => ({
      key,
      symbol,
      name,
      exchange,
      currency,
      market,
      day,
      firedAt,
      price,
      changePct,
      dayPct,
      weekPct,
      dayMissed: dayMissed === true,
      weekMissed: weekMissed === true,
    })),
  };
}
