/** Taranan ABD borsaları. "ALL" seçimi tümünü birlikte gösterir. */
export const EXCHANGES = ["NASDAQ", "NYSE", "AMEX", "OTC", "CBOE"] as const;

export const EXCHANGE_LABELS: Record<string, string> = {
  ALL: "Tümü",
  NASDAQ: "NASDAQ",
  NYSE: "NYSE",
  AMEX: "AMEX",
  OTC: "OTC",
  CBOE: "CBOE",
};
