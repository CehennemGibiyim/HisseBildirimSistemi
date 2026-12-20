/** Tarama sağlığı: son başarılı turun zamanı ve üst üste başarısız tur sayısı. */
export interface ScanHealth {
  lastSuccessAt: number;
  failedTurns: number;
  dataTime: number;
}

/** Bu sayıda ardışık başarısız tur (tur ≈ 2 dk) "uzun süredir başarısız" sayılır. */
export const SCAN_FAIL_WARN_TURNS = 3;
/** Başarısız tur varken son başarılı turdan bu süre geçtiyse de uyarılır. */
export const SCAN_FAIL_WARN_MS = 10 * 60_000;

interface RawHealth {
  fetchedAt?: unknown;
  lastSuccessAt?: unknown;
  failedTurns?: unknown;
}

/** Veri dosyasındaki sağlık alanlarını güvenli sayılara çevirir; eksikse eski davranışa düşer. */
export function healthOf(source: RawHealth, fallbackAt = 0): { lastSuccessAt: number; failedTurns: number } {
  const fetchedAt = Number(source.fetchedAt) || fallbackAt;
  const lastSuccess = Number(source.lastSuccessAt);
  return {
    lastSuccessAt: Number.isFinite(lastSuccess) && lastSuccess > 0 ? lastSuccess : fetchedAt,
    failedTurns: Math.max(0, Math.floor(Number(source.failedTurns) || 0)),
  };
}

/** `incoming`, `existing` kaydından daha yeni mi (aynı yaşta daha çok başarısızlık taşıyorsa da yeni sayılır)? */
export function isNewerScan(
  incoming: { fetchedAt: number; failedTurns?: number },
  existing: { fetchedAt: number; failedTurns?: number },
): boolean {
  if (incoming.fetchedAt !== existing.fetchedAt) return incoming.fetchedAt > existing.fetchedAt;
  return (incoming.failedTurns ?? 0) >= (existing.failedTurns ?? 0);
}

let current: ScanHealth | null = null;
const listeners = new Set<() => void>();

export function setScanHealth(health: ScanHealth): void {
  current = health;
  for (const listener of listeners) listener();
}

/** Ekrandaki sağlık şeridinin okuduğu anlık görüntü sağlığı. */
export function reportScanHealth(snapshot: RawHealth): void {
  const health = healthOf(snapshot);
  setScanHealth({ ...health, dataTime: Number(snapshot.fetchedAt) || health.lastSuccessAt });
}

/** Uyarı koşulu: çok ardışık başarısız tur ya da başarısızlık varken son başarıdan bu süre geçmesi. */
export function isScanFailing(lastSuccessAt: number, failedTurns: number, now: number): boolean {
  return (
    failedTurns >= SCAN_FAIL_WARN_TURNS ||
    (failedTurns > 0 && Math.max(0, now - lastSuccessAt) >= SCAN_FAIL_WARN_MS)
  );
}

export function getScanHealth(): ScanHealth | null {
  return current;
}

export function subscribeScanHealth(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
