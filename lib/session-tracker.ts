/**
 * "İzleme başlangıcından itibaren" ölçütü için günün ilk görülen fiyatlarını tutar.
 * Statik sürümde sunucu yok; temel fiyatlar tarayıcının localStorage'ında saklanır
 * ve New York günü değiştiğinde kendiliğinden sıfırlanır.
 */

const KEY = "nasdaq-radar:baseline:v1";

interface Entry {
  price: number;
  at: number;
  day: string;
}

type Store = Record<string, Entry>;

/** Gün içindeki temel fiyatlar bellekte tutulur; yazma tek seferde birleştirilir. */
let cache: Store | null = null;
let cacheDay = "";
let flushQueued = false;

export function newYorkDayKey(date = new Date()): string {
  return date.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

function read(): Store {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function write(store: Store): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* kota dolu ya da gizli mod: yok say */
  }
}

/** Bugünün kayıtlarını yükler; önceki günlerden kalanları temizler. */
function load(day: string): Store {
  if (cache && cacheDay === day) return cache;
  const stored = read();
  const next: Store = {};
  for (const [symbol, entry] of Object.entries(stored)) {
    if (entry && entry.day === day && Number.isFinite(entry.price) && entry.price > 0) next[symbol] = entry;
  }
  cache = next;
  cacheDay = day;
  return next;
}

/** Binlerce sembolde her sembol için ayrı yazma yapmamak üzere yazmayı birleştirir. */
function queueWrite(store: Store): void {
  if (typeof window === "undefined" || flushQueued) return;
  flushQueued = true;
  queueMicrotask(() => {
    flushQueued = false;
    write(store);
  });
}

export function trackAndGetBaseline(
  symbol: string,
  price: number,
  day = newYorkDayKey(),
): { price: number; at: number } {
  if (typeof window === "undefined") {
    return { price, at: Date.now() };
  }
  const store = load(day);
  const current = store[symbol];

  if (!current || current.day !== day || !Number.isFinite(current.price) || current.price <= 0) {
    const fresh: Entry = { price, at: Date.now(), day };
    store[symbol] = fresh;
    queueWrite(store);
    return { price: fresh.price, at: fresh.at };
  }

  return { price: current.price, at: current.at };
}
