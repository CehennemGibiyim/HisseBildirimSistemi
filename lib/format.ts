const priceFmt = new Intl.NumberFormat("en-US", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const compactFmt = new Intl.NumberFormat("tr-TR", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export function fmtPrice(value: number, currency = "USD"): string {
  if (!Number.isFinite(value)) return "—";
  if (currency === "USD") return `$${priceFmt.format(value)}`;
  return `${priceFmt.format(value)} ${currency}`;
}

export function fmtPct(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("tr-TR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}%`;
}

export function fmtSigned(value: number, currency = "USD"): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${sign}${priceFmt.format(Math.abs(value))}${currency === "USD" ? "" : ` ${currency}`}`;
}

export function fmtVolume(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  return compactFmt.format(value);
}

export function fmtMarketCap(value: number, currency = "USD"): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  // Piyasa değeri kaynakta yerel para biriminde gelir; birim para birimiyle birlikte yazılır.
  const prefix = currency === "USD" ? "$" : "";
  const suffix = currency === "USD" ? "" : ` ${currency}`;
  if (value >= 1e12) return `${prefix}${(value / 1e12).toFixed(2)} Tn${suffix}`;
  if (value >= 1e9) return `${prefix}${(value / 1e9).toFixed(2)} Mr${suffix}`;
  if (value >= 1e6) return `${prefix}${(value / 1e6).toFixed(1)} Mn${suffix}`;
  return `${prefix}${value.toLocaleString("tr-TR")}${suffix}`;
}

export function fmtClock(timestamp: number | null): string {
  if (!timestamp) return "--:--:--";
  // Üst çubukta "NY" etiketiyle gösterilir; kullanıcının yerel saati değil New York saati olmalı.
  return new Date(timestamp).toLocaleTimeString("tr-TR", { hour12: false, timeZone: "America/New_York" });
}

export function timeAgo(timestamp: number, now = Date.now()): string {
  if (!timestamp) return "";
  const diff = now - timestamp;
  if (diff < 60_000) return "az önce";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) return `${minutes} dk önce`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} sa önce`;
  const days = Math.floor(hours / 24);
  return `${days} gün önce`;
}

/** Tarama turu 2 dakikada bir döner; kalıcılık serisi bu süreye çevrilir. */
export const STREAK_TURN_MINUTES = 2;

/** Kaç turdur eşik üstünde olduğunu okunur süreye çevirir: "son 10 dk", "son 110 dk", "son 2 sa 10 dk". */
export function streakLabel(streak: number): string {
  const minutes = Math.max(0, Math.round(streak)) * STREAK_TURN_MINUTES;
  // 2 saate kadar dakika okunur ve kısa kalır; sonrasında saat biçimine geçilir.
  if (minutes < 120) return `son ${minutes} dk`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `son ${hours} sa ${rest} dk` : `son ${hours} sa`;
}

export function pctClass(value: number): string {
  if (value > 0) return "is-up";
  if (value < 0) return "is-down";
  return "is-flat";
}
