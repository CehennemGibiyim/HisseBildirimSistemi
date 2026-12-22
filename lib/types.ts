export type BaselineMode = "day" | "low" | "session";
export type FiredTrigger = BaselineMode;
export type SentimentLabel = "positive" | "neutral" | "negative";

export interface ScanRow {
  symbol: string;
  name: string;
  sector: string;
  /** Taranan ülke piyasası (america, turkey, germany…). */
  market: string;
  /** Hisse hangi borsada işlem görüyor (NASDAQ, LSE, XETR, BIST…). */
  exchange: string;
  /** Fiyatın para birimi (USD, TRY, EUR…). */
  currency: string;
  price: number;
  changePct: number;
  changeAbs: number;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  marketCap: number;
  /** Göreli hacim: hacim / 10 günlük ortalama hacim. */
  relVolume?: number;
  /** 52 haftalık zirve fiyatı. */
  week52High?: number;
  /** Kaç tarama turudur %10 üzerinde olduğu (kalıcılık). */
  streak?: number;
}

export interface ScanQuote extends ScanRow {
  /** Benzersiz kayıt anahtarı: BORSA:SEMBOL. Aynı kod farklı ülkelerde tekrar edebilir. */
  key: string;
  lowPct: number;
  sessionPct: number;
  sessionBase: number;
  trackedSince: number;
  updatedAt: number;
  rangePos: number;
}

export interface NewsItem {
  id: string;
  symbol: string;
  title: string;
  publisher: string;
  link: string;
  publishedAt: number;
  sentiment: number;
  label: SentimentLabel;
  tags: string[];
}

export interface Signal {
  id: string;
  /** Benzersiz kayıt anahtarı: BORSA:SEMBOL. */
  key: string;
  symbol: string;
  name: string;
  sector: string;
  exchange: string;
  currency: string;
  price: number;
  changePct: number;
  trigger: FiredTrigger;
  triggerLabel: string;
  triggerPct: number;
  threshold: number;
  baseline: number;
  strength: number;
  severity: "watch" | "strong" | "extreme";
  dayHigh: number;
  dayLow: number;
  volume: number;
  marketCap: number;
  rangePos: number;
  streak: number;
  relVolume: number;
  week52High: number;
  headline: NewsItem | null;
  newsImpact: number;
  detectedAt: number;
  updatedAt: number;
}

export interface MarketSession {
  isOpen: boolean;
  label: string;
  timezone: string;
  clock: string;
  nextEvent: string;
}

export interface ExchangeCount {
  code: string;
  count: number;
}

export interface MarketResponse {
  quotes: ScanQuote[];
  signals: Signal[];
  near: Signal[];
  totalScanned: number;
  session: MarketSession;
  threshold: number;
  mode: BaselineMode;
  /** Seçili piyasa: "ALL" ya da ülke piyasa kodu (america, turkey…). */
  exchange: string;
  /** Seçicide gösterilen piyasa ve taranan hisse sayıları. */
  exchanges: ExchangeCount[];
  serverTime: number;
  /** Tarama anlık görüntüsünün üretildiği an (ms). */
  dataTime: number;
}

export interface NewsResponse {
  items: Record<string, NewsItem[]>;
  updatedAt: number;
}

export interface Position {
  symbol: string;
  shares: number;
  cost: number;
}
