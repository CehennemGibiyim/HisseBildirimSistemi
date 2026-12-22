/** Taranan dünya piyasaları (TradingView ülke tarayıcıları). "ALL" seçimi tümünü gösterir. */
export type MarketRegion = "ABD" | "Avrupa" | "Asya-Pasifik" | "Amerika" | "Afrika ve Orta Doğu";

export interface MarketDef {
  code: string;
  label: string;
  region: MarketRegion;
}

export const MARKETS: MarketDef[] = [
  { code: "america", label: "ABD", region: "ABD" },

  { code: "uk", label: "Birleşik Krallık", region: "Avrupa" },
  { code: "germany", label: "Almanya", region: "Avrupa" },
  { code: "france", label: "Fransa", region: "Avrupa" },
  { code: "netherlands", label: "Hollanda", region: "Avrupa" },
  { code: "belgium", label: "Belçika", region: "Avrupa" },
  { code: "luxembourg", label: "Lüksemburg", region: "Avrupa" },
  { code: "ireland", label: "İrlanda", region: "Avrupa" },
  { code: "spain", label: "İspanya", region: "Avrupa" },
  { code: "portugal", label: "Portekiz", region: "Avrupa" },
  { code: "italy", label: "İtalya", region: "Avrupa" },
  { code: "switzerland", label: "İsviçre", region: "Avrupa" },
  { code: "austria", label: "Avusturya", region: "Avrupa" },
  { code: "sweden", label: "İsveç", region: "Avrupa" },
  { code: "norway", label: "Norveç", region: "Avrupa" },
  { code: "denmark", label: "Danimarka", region: "Avrupa" },
  { code: "finland", label: "Finlandiya", region: "Avrupa" },
  { code: "iceland", label: "İzlanda", region: "Avrupa" },
  { code: "poland", label: "Polonya", region: "Avrupa" },
  { code: "czech", label: "Çekya", region: "Avrupa" },
  { code: "slovakia", label: "Slovakya", region: "Avrupa" },
  { code: "hungary", label: "Macaristan", region: "Avrupa" },
  { code: "romania", label: "Romanya", region: "Avrupa" },
  { code: "bulgaria", label: "Bulgaristan", region: "Avrupa" },
  { code: "croatia", label: "Hırvatistan", region: "Avrupa" },
  { code: "slovenia", label: "Slovenya", region: "Avrupa" },
  { code: "serbia", label: "Sırbistan", region: "Avrupa" },
  { code: "greece", label: "Yunanistan", region: "Avrupa" },
  { code: "cyprus", label: "Kıbrıs", region: "Avrupa" },
  { code: "estonia", label: "Estonya", region: "Avrupa" },
  { code: "latvia", label: "Letonya", region: "Avrupa" },
  { code: "lithuania", label: "Litvanya", region: "Avrupa" },
  { code: "russia", label: "Rusya", region: "Avrupa" },
  { code: "turkey", label: "Türkiye", region: "Avrupa" },

  { code: "japan", label: "Japonya", region: "Asya-Pasifik" },
  { code: "china", label: "Çin", region: "Asya-Pasifik" },
  { code: "hongkong", label: "Hong Kong", region: "Asya-Pasifik" },
  { code: "taiwan", label: "Tayvan", region: "Asya-Pasifik" },
  { code: "korea", label: "Güney Kore", region: "Asya-Pasifik" },
  { code: "india", label: "Hindistan", region: "Asya-Pasifik" },
  { code: "pakistan", label: "Pakistan", region: "Asya-Pasifik" },
  { code: "bangladesh", label: "Bangladeş", region: "Asya-Pasifik" },
  { code: "srilanka", label: "Sri Lanka", region: "Asya-Pasifik" },
  { code: "singapore", label: "Singapur", region: "Asya-Pasifik" },
  { code: "malaysia", label: "Malezya", region: "Asya-Pasifik" },
  { code: "indonesia", label: "Endonezya", region: "Asya-Pasifik" },
  { code: "thailand", label: "Tayland", region: "Asya-Pasifik" },
  { code: "philippines", label: "Filipinler", region: "Asya-Pasifik" },
  { code: "vietnam", label: "Vietnam", region: "Asya-Pasifik" },
  { code: "australia", label: "Avustralya", region: "Asya-Pasifik" },
  { code: "newzealand", label: "Yeni Zelanda", region: "Asya-Pasifik" },

  { code: "canada", label: "Kanada", region: "Amerika" },
  { code: "mexico", label: "Meksika", region: "Amerika" },
  { code: "brazil", label: "Brezilya", region: "Amerika" },
  { code: "argentina", label: "Arjantin", region: "Amerika" },
  { code: "chile", label: "Şili", region: "Amerika" },
  { code: "colombia", label: "Kolombiya", region: "Amerika" },
  { code: "peru", label: "Peru", region: "Amerika" },
  { code: "venezuela", label: "Venezuela", region: "Amerika" },

  { code: "ksa", label: "Suudi Arabistan", region: "Afrika ve Orta Doğu" },
  { code: "uae", label: "Birleşik Arap Emirlikleri", region: "Afrika ve Orta Doğu" },
  { code: "qatar", label: "Katar", region: "Afrika ve Orta Doğu" },
  { code: "kuwait", label: "Kuveyt", region: "Afrika ve Orta Doğu" },
  { code: "bahrain", label: "Bahreyn", region: "Afrika ve Orta Doğu" },
  { code: "oman", label: "Umman", region: "Afrika ve Orta Doğu" },
  { code: "israel", label: "İsrail", region: "Afrika ve Orta Doğu" },
  { code: "egypt", label: "Mısır", region: "Afrika ve Orta Doğu" },
  { code: "morocco", label: "Fas", region: "Afrika ve Orta Doğu" },
  { code: "tunisia", label: "Tunus", region: "Afrika ve Orta Doğu" },
  { code: "kenya", label: "Kenya", region: "Afrika ve Orta Doğu" },
  { code: "nigeria", label: "Nijerya", region: "Afrika ve Orta Doğu" },
];

export const REGION_ORDER: MarketRegion[] = [
  "ABD",
  "Avrupa",
  "Asya-Pasifik",
  "Amerika",
  "Afrika ve Orta Doğu",
];

export interface MarketGroup {
  region: MarketRegion;
  markets: MarketDef[];
}

export const MARKET_GROUPS: MarketGroup[] = REGION_ORDER.map((region) => ({
  region,
  markets: MARKETS.filter((market) => market.region === region),
}));

export const MARKET_LABELS: Record<string, string> = {
  ALL: "Tümü (dünya)",
  ...Object.fromEntries(MARKETS.map((market) => [market.code, market.label])),
};

export function marketLabel(code: string): string {
  return MARKET_LABELS[code] ?? code.toUpperCase();
}
