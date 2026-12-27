import { serverNow, syncServerClock } from "./clock";
import { MARKETS } from "./markets";
import { healthOf, isNewerScan, reportScanHealth } from "./scan-health";
import { marketSession } from "./session";
import { scoreHeadline } from "./sentiment";
import { buildQuotes, buildSignals } from "./signals";
import type {
  BaselineMode,
  ExchangeCount,
  LedgerEntry,
  LedgerOutcome,
  MarketResponse,
  NewsItem,
  ScanRow,
  SignalLedger,
} from "./types";

/** GitHub Actions'ın 2 dakikada bir tazelediği tarama anlık görüntüsü. */
export interface SnapshotHeadline {
  title: string;
  link: string;
  publisher: string;
  publishedAt: number;
}

export interface Snapshot {
  /** Veri dosyasının yazıldığı sunucu saati (varsa). */
  serverTime?: number;
  fetchedAt: number;
  lastSuccessAt?: number; // son başarılı taramanın sunucu zamanı
  failedTurns?: number; // üst üste başarısız tur sayısı (başarıda 0)
  totalCount: number;
  /** Piyasa başına taranan hisse sayısı (seçicide gösterilir). */
  marketCounts?: Record<string, number>;
  quotes: ScanRow[];
  news: Record<string, SnapshotHeadline[]>;
  /** Sinyal isabet defteri özeti (veri dosyasında yoksa tanımsız). */
  ledger?: SignalLedger;
}

export interface SnapshotMarket {
  market: MarketResponse;
  news: Record<string, NewsItem[]>;
  source: "live" | "bundled";
}

export type SnapshotSource = "live" | "bundled" | "cached";

export interface LoadedSnapshot {
  snapshot: Snapshot;
  source: SnapshotSource;
}

/** Son yüklemede GitHub ya da aynadan canlı veri alınabildi mi? */
let lastLiveReachable = false;

export function wasLiveReachable(): boolean {
  return lastLiveReachable;
}

const RAW_URL = "https://raw.githubusercontent.com/CehennemGibiyim/HisseBildirimSistemi/data/market.json";
/** Taze ayna: raw.githack, GitHub dosyasını ~1 dk önbellekle sunar. */
const GITHACK_URL = "https://raw.githack.com/CehennemGibiyim/HisseBildirimSistemi/data/market.json";
/** Yedek ayna: jsDelivr 12 saate kadar eski kopya verebilir. */
const JSDELIVR_URL = "https://cdn.jsdelivr.net/gh/CehennemGibiyim/HisseBildirimSistemi@data/market.json";
const MIRROR_URLS = [GITHACK_URL, JSDELIVR_URL] as const;
/** Bağlantı yoklaması için canlı adresler; aynalardan en az biri erişilebilirse çevrimiçi sayılır. */
export const LIVE_URLS = [RAW_URL, GITHACK_URL, JSDELIVR_URL] as const;
const BUNDLED_URL = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/data/market.json`;
const REFRESH_BUCKET = 2 * 60_000;
const REQUEST_TIMEOUT_MS = 6_000;
/** Bu yaştan eski manşetler akışa ve sinyal başlığına girmez. */
const NEWS_MAX_AGE_MS = 14 * 86_400_000;
/** Cihazda saklanan son anlık görüntü: çevrimdışıyken seçili piyasanın ilk hareketleri. */
const LOCAL_KEY = "nasdaq-radar:snapshot:v1";
const LOCAL_QUOTES = 300;
/** Panele gönderilen hareket listesi satırı (piyasa başına). */
const UI_QUOTE_LIMIT = 120;

function num(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function ledgerOutcome(raw: unknown): LedgerOutcome {
  const source = (raw ?? {}) as Partial<LedgerOutcome>;
  return {
    count: num(source.count),
    avgPct: num(source.avgPct),
    medianPct: num(source.medianPct),
    hitRatePct: num(source.hitRatePct),
    missed: num(source.missed),
  };
}

function normalizeLedger(raw: unknown): SignalLedger | null {
  const source = raw as Partial<SignalLedger> | undefined;
  if (!source || typeof source !== "object" || !Array.isArray(source.entries)) return null;
  const entries: LedgerEntry[] = [];
  for (const item of source.entries) {
    const entry = item as Partial<LedgerEntry>;
    if (!entry || typeof entry.key !== "string" || typeof entry.symbol !== "string") continue;
    const price = num(entry.price);
    const firedAt = num(entry.firedAt);
    if (price <= 0 || firedAt <= 0) continue;
    entries.push({
      key: entry.key,
      symbol: entry.symbol,
      name: typeof entry.name === "string" ? entry.name : entry.symbol,
      exchange: typeof entry.exchange === "string" ? entry.exchange : "",
      currency: typeof entry.currency === "string" ? entry.currency : "USD",
      market: typeof entry.market === "string" ? entry.market : "",
      day: typeof entry.day === "string" ? entry.day : "",
      firedAt,
      price,
      changePct: num(entry.changePct),
      dayPct: typeof entry.dayPct === "number" && Number.isFinite(entry.dayPct) ? entry.dayPct : null,
      weekPct: typeof entry.weekPct === "number" && Number.isFinite(entry.weekPct) ? entry.weekPct : null,
      dayMissed: entry.dayMissed === true,
      weekMissed: entry.weekMissed === true,
    });
  }
  return {
    updatedAt: num(source.updatedAt),
    minChange: num(source.minChange) || 20,
    total: num(source.total) || entries.length,
    day: ledgerOutcome(source.day),
    week: ledgerOutcome(source.week),
    entries,
  };
}

function normalize(snapshot: Snapshot): Snapshot | null {
  if (!snapshot || !Array.isArray(snapshot.quotes) || snapshot.quotes.length === 0) return null;

  const quotes: ScanRow[] = [];
  const seen = new Set<string>();
  for (const row of snapshot.quotes) {
    const symbol = String(row?.symbol ?? "").toUpperCase();
    const price = num(row?.price);
    if (!symbol || price <= 0) continue;
    const exchange = String(row?.exchange ?? "NASDAQ").toUpperCase() || "NASDAQ";
    // Aynı kod farklı borsalarda olabilir; tekrar eden kayıt bir kez alınır.
    const key = `${exchange}:${symbol}`;
    if (seen.has(key)) continue;
    seen.add(key);
    quotes.push({
      symbol,
      name: String(row?.name ?? symbol),
      sector: String(row?.sector ?? "Diğer"),
      market: String(row?.market ?? "america").toLowerCase() || "america",
      exchange,
      currency: String(row?.currency ?? "USD").toUpperCase() || "USD",
      price,
      changePct: num(row?.changePct),
      changeAbs: num(row?.changeAbs),
      prevClose: num(row?.prevClose) || price,
      open: num(row?.open) || price,
      high: num(row?.high) || price,
      low: num(row?.low) || price,
      volume: num(row?.volume),
      marketCap: num(row?.marketCap),
      relVolume: num(row?.relVolume) || undefined,
      week52High: num(row?.week52High) || undefined,
      streak: num(row?.streak) || undefined,
    });
  }

  if (!quotes.length) return null;

  const cutoff = Date.now() - NEWS_MAX_AGE_MS;
  const news: Record<string, SnapshotHeadline[]> = {};
  for (const [symbol, items] of Object.entries(snapshot.news ?? {})) {
    if (!Array.isArray(items)) continue;
    news[symbol.toUpperCase()] = items
      .filter((item) => item && typeof item.title === "string" && item.title.length > 1)
      .map((item) => ({
        title: item.title,
        link: typeof item.link === "string" ? item.link : "",
        publisher: typeof item.publisher === "string" ? item.publisher : "Haber",
        publishedAt: num(item.publishedAt) || Date.now(),
      }))
      .filter((item) => item.publishedAt >= cutoff)
      .slice(0, 10);
  }

  return {
    serverTime: num(snapshot.serverTime) || undefined,
    fetchedAt: num(snapshot.fetchedAt) || Date.now(),
    ...healthOf(snapshot, Date.now()),
    totalCount: num(snapshot.totalCount) || quotes.length,
    marketCounts: snapshot.marketCounts,
    quotes,
    news,
    ledger: normalizeLedger(snapshot.ledger) ?? undefined,
  };
}

async function request(url: string): Promise<Snapshot | null> {
  try {
    const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    if (!res.ok) return null;
    const snapshot = normalize((await res.json()) as Snapshot);
    if (!snapshot) return null;
    // Seans saati cihazın saatine bağlı kalmasın: sunucu saatini yanıttan öğren.
    syncServerClock(res.headers.get("date"), snapshot.serverTime ?? snapshot.fetchedAt);
    return snapshot;
  } catch {
    return null;
  }
}

function readLocalSnapshot(): Snapshot | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { snapshot?: Snapshot };
    return parsed?.snapshot ? normalize(parsed.snapshot) : null;
  } catch {
    return null;
  }
}

/** En taze anlık görüntüyü cihazda tutar; çevrimdışıyken son görülen canlı veri gösterilir. */
function saveLocalSnapshot(snapshot: Snapshot): void {
  if (typeof window === "undefined") return;
  const existing = readLocalSnapshot();
  if (existing && !isNewerScan(snapshot, existing)) return;
  try {
    const trimmed: Snapshot = { ...snapshot, quotes: snapshot.quotes.slice(0, LOCAL_QUOTES) };
    window.localStorage.setItem(LOCAL_KEY, JSON.stringify({ snapshot: trimmed }));
  } catch {
    /* kota dolu ya da gizli mod: yok say */
  }
}

/**
 * Bağlantı yoklaması: canlı veri kaynakları paralel denenir;
 * en az biri 2xx yanıt verirse bağlantı var sayılır.
 */
export async function probeLive(timeoutMs = 4_000): Promise<boolean> {
  const probe = async (url: string) => {
    const head = await fetch(url, {
      method: "HEAD",
      mode: "cors",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (head.ok) return;
    // githack gibi bazı aynalar HEAD'e 403 döner; kısa bir GET ile doğrula.
    if (head.status !== 403 && head.status !== 405) throw new Error(`HTTP ${head.status}`);
    const get = await fetch(url, {
      method: "GET",
      mode: "cors",
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!get.ok) throw new Error(`HTTP ${get.status}`);
  };
  const results = await Promise.allSettled(LIVE_URLS.map(probe));
  return results.some((result) => result.status === "fulfilled");
}

/**
 * İki kaynaktan en tazesini seçer. Cihazdaki kayıt ağdan gelen veriden daha tazeyse
 * kayıt gösterilir (ör. jsDelivr yedek aynası 12 saate kadar gecikebilir).
 */
function pickFreshest(
  network: Snapshot | null,
  stored: Snapshot | null,
  networkSource: "live" | "bundled",
): LoadedSnapshot | null {
  if (network && stored) {
    return isNewerScan(network, stored)
      ? { snapshot: network, source: networkSource }
      : { snapshot: stored, source: "cached" };
  }
  if (network) return { snapshot: network, source: networkSource };
  if (stored) return { snapshot: stored, source: "cached" };
  return null;
}

/**
 * Sıra: GitHub'daki canlı anlık görüntü, taze ayna (githack), yedek ayna (jsDelivr),
 * depoyla gelen yedek dosya, cihazda saklanan son anlık görüntü. Ağdan gelen veri her
 * zaman cihazdaki kayıtla karşılaştırılır; en tazesi seçilir ve cihaza kaydedilir.
 */
export async function loadSnapshot(): Promise<LoadedSnapshot | null> {
  const bucket = Math.floor(Date.now() / REFRESH_BUCKET);
  // GitHub taze kaynak; erişilemezse aynalardan en tazesini seç.
  const raw = await request(`${RAW_URL}?t=${bucket}`);
  let mirror: Snapshot | null = null;
  if (!raw) {
    const candidates = await Promise.all(MIRROR_URLS.map((url) => request(`${url}?t=${bucket}`)));
    mirror = candidates.reduce<Snapshot | null>(
      (best, next) => (next && (!best || isNewerScan(next, best)) ? next : best),
      null,
    );
  }
  const live = raw ?? mirror;
  const stored = readLocalSnapshot();
  lastLiveReachable = Boolean(live);

  if (live) {
    // Ayna gecikmeli olabilir: ağdan gelen veri cihazdaki kayıtla karşılaştırılır.
    const picked = pickFreshest(live, stored, "live")!;
    // En tazesi cihaza yazılır; saveLocalSnapshot daha eskisini kaydetmez.
    saveLocalSnapshot(picked.snapshot);
    return picked;
  }

  const bundled = await request(`${BUNDLED_URL}?t=${bucket}`);
  if (bundled) saveLocalSnapshot(bundled);
  const local = readLocalSnapshot();
  return pickFreshest(bundled, local, "bundled");
}

function toNewsItems(snapshot: Snapshot): Record<string, NewsItem[]> {
  const out: Record<string, NewsItem[]> = {};

  for (const [symbol, headlines] of Object.entries(snapshot.news)) {
    out[symbol] = headlines.map((headline) => {
      const analysis = scoreHeadline(headline.title);
      return {
        id: `${symbol}-${headline.link || headline.title}`,
        symbol,
        title: headline.title,
        publisher: headline.publisher,
        link: headline.link,
        publishedAt: headline.publishedAt,
        sentiment: Number(analysis.sentiment.toFixed(3)),
        label: analysis.label,
        tags: analysis.tags,
      };
    });
  }

  return out;
}

function marketCounts(snapshot: Snapshot): ExchangeCount[] {
  const counts = new Map<string, number>();
  for (const [code, count] of Object.entries(snapshot.marketCounts ?? {})) {
    if (num(count) > 0) counts.set(code, num(count));
  }
  // Sayaçta olmayan piyasa (eski biçimli dosya ya da yeni bir kod) satırlardan sayılır.
  const fromQuotes = new Map<string, number>();
  for (const row of snapshot.quotes) {
    const code = row.market || "america";
    fromQuotes.set(code, (fromQuotes.get(code) ?? 0) + 1);
  }
  for (const [code, count] of fromQuotes) if (!counts.has(code)) counts.set(code, count);
  const list: ExchangeCount[] = [{ code: "ALL", count: snapshot.totalCount || snapshot.quotes.length }];
  for (const { code } of MARKETS) {
    const count = counts.get(code) ?? 0;
    if (count > 0) {
      list.push({ code, count });
      counts.delete(code);
    }
  }
  // Beklenmeyen bir piyasa kodu gelirse seçiciye yine eklenir; hiçbir piyasa dışarıda kalmasın.
  for (const [code, count] of [...counts].sort((a, b) => b[1] - a[1])) {
    if (code !== "ALL") list.push({ code, count });
  }
  return list;
}

export function buildSnapshotMarket(
  snapshot: Snapshot,
  threshold: number,
  mode: BaselineMode,
  exchange = "ALL",
): SnapshotMarket {
  // Temel fiyatlar tüm hisseler için tutulur; sinyaller yalnızca seçili piyasadan çıkar.
  const allQuotes = buildQuotes(snapshot.quotes);
  const filtered = exchange === "ALL" ? allQuotes : allQuotes.filter((quote) => quote.market === exchange);
  const news = toNewsItems(snapshot);
  const { signals, near } = buildSignals(filtered, threshold, mode, (symbol) => news[symbol] ?? []);
  reportScanHealth(snapshot);

  return {
    market: {
      quotes: filtered.slice(0, UI_QUOTE_LIMIT),
      signals: signals.slice(0, 40),
      near,
      totalScanned: exchange === "ALL" ? snapshot.totalCount : filtered.length,
      session: marketSession(new Date(serverNow())),
      threshold,
      mode,
      exchange,
      exchanges: marketCounts(snapshot),
      serverTime: Date.now(),
      dataTime: snapshot.fetchedAt,
      ledger: snapshot.ledger ?? null,
    },
    news,
    source: "live",
  };
}
