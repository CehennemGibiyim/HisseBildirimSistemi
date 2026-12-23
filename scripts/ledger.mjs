/**
 * Sinyal isabet defteri.
 * Günlük %20 ve üzeri artış gösteren hisseleri gün başına bir kez kaydeder; sonraki gün
 * (24 saat sonraki ilk tarama fiyatı) ve sonraki hafta (7 gün sonraki ilk tarama fiyatı)
 * getirisini ölçer. Kayıtlar veri dalında `ledger.json` olarak tutulur.
 */

export const LEDGER_MIN_CHANGE = 20;
export const DAY_MS = 24 * 3_600_000;
export const WEEK_MS = 7 * DAY_MS;
/** Kayıtlar en fazla 10 gün tutulur; haftalık ölçüm 7. günde tamamlanır. */
export const KEEP_MS = 10 * DAY_MS;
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
    });
  }
  return { updatedAt: Number(raw.updatedAt) || 0, minChange: LEDGER_MIN_CHANGE, entries };
}

function outcomeStat(entries, pick) {
  const values = entries.map(pick).filter((value) => typeof value === "number" && Number.isFinite(value));
  if (!values.length) return { count: 0, avgPct: 0, medianPct: 0, hitRatePct: 0 };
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
  };
}

export function buildStats(entries) {
  return { day: outcomeStat(entries, (entry) => entry.dayPct), week: outcomeStat(entries, (entry) => entry.weekPct) };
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

  // 1) Bu turda eşiği aşan yeni sinyalleri kaydet (aynı hisse aynı gün bir kez).
  const seen = new Set(entries.map((entry) => `${entry.key}|${entry.day}`));
  for (const row of rows) {
    if (!(row.changePct >= LEDGER_MIN_CHANGE) || !(row.price > 0)) continue;
    const key = row.key ?? `${row.exchange}:${row.symbol}`;
    const id = `${key}|${day}`;
    if (seen.has(id)) continue;
    seen.add(id);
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
    const dayDue = entry.dayPct === null && age >= DAY_MS;
    const weekDue = entry.weekPct === null && age >= WEEK_MS;
    if (!dayDue && !weekDue) continue;
    const price = rowPrices.get(entry.key) ?? prices.get(entry.key);
    if (Number.isFinite(price) && price > 0) {
      if (dayDue) entry.dayPct = changeOf(price, entry.price);
      if (weekDue) entry.weekPct = changeOf(price, entry.price);
    } else {
      pending.add(entry.key);
    }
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
    entries: entries.slice(0, PUBLIC_ENTRIES).map(({ key, symbol, name, exchange, currency, market, day, firedAt, price, changePct, dayPct, weekPct }) => ({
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
    })),
  };
}
