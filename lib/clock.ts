"use client";

const CLOCK_KEY = "nasdaq-radar:clock:v1";

function readOffset(): number {
  if (typeof window === "undefined") return 0;
  try {
    const value = Number(window.localStorage.getItem(CLOCK_KEY));
    return Number.isFinite(value) ? value : 0;
  } catch {
    return 0;
  }
}

/** Sunucu saati ile cihaz saati arasındaki fark (ms). Son değer cihazda saklanır. */
let serverOffsetMs = readOffset();

/** Cihazın saati yanlış olsa da sunucu saatine göre şimdiki an (ms). */
export function serverNow(): number {
  return Date.now() + serverOffsetMs;
}

/**
 * Sunucu saatini öğrenir. Öncelik yanıtın HTTP Date başlığında (güncel sunucu saati);
 * başlık yoksa veri dosyasındaki `serverTime` (yoksa `fetchedAt`) kullanılır.
 * Böylece ayna gecikmeli olsa da (12 saate kadar) saat kaymaz.
 */
export function syncServerClock(httpDate: string | null, fileTime: number, receivedAt = Date.now()): void {
  const headerTime = httpDate ? Date.parse(httpDate) : NaN;
  const serverTime = Number.isFinite(headerTime) ? headerTime : fileTime;
  if (!Number.isFinite(serverTime) || serverTime <= 0) return;

  serverOffsetMs = serverTime - receivedAt;
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(CLOCK_KEY, String(Math.round(serverOffsetMs)));
  } catch {
    /* kota dolu ya da gizli mod: yok say */
  }
}
