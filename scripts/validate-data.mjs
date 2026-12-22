#!/usr/bin/env node
/**
 * Veri dosyası şema denetimi.
 * Bozuk şemayı ve boş hisse listesini yakalar; duman testi de aynı denetimi kullanır.
 *
 * Kullanım: node scripts/validate-data.mjs [URL | dosya yolu]
 * Kaynak verilmezse canlı kaynaklar denenir: GitHub (data dalı), sonra ayna.
 */
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const RAW_URL = "https://raw.githubusercontent.com/CehennemGibiyim/HisseBildirimSistemi/data/market.json";
const MIRROR_URL = "https://cdn.jsdelivr.net/gh/CehennemGibiyim/HisseBildirimSistemi@data/market.json";
const MAX_ERRORS = 12;

const isNum = (value) => typeof value === "number" && Number.isFinite(value);
const isText = (value) => typeof value === "string" && value.trim().length > 0;

/** Hataları döndürür; boş dizi = şema geçerli. */
export function validateSnapshot(data) {
  const errors = [];
  const add = (message) => {
    if (errors.length < MAX_ERRORS) errors.push(message);
  };

  if (!data || typeof data !== "object" || Array.isArray(data)) return ["kök değer nesne değil"];

  if (!isNum(data.fetchedAt) || data.fetchedAt <= 0) add("fetchedAt yok ya da geçersiz");
  if (!isNum(data.lastSuccessAt) || data.lastSuccessAt <= 0) add("lastSuccessAt yok ya da geçersiz");
  else if (isNum(data.fetchedAt) && data.lastSuccessAt > data.fetchedAt + 1000) add("lastSuccessAt fetchedAt'ten ileri");
  if (!Number.isInteger(data.failedTurns) || data.failedTurns < 0) add("failedTurns yok ya da geçersiz");
  if (!isNum(data.totalCount) || data.totalCount <= 0) add("totalCount yok ya da geçersiz");

  if (!Array.isArray(data.quotes)) {
    add("quotes dizi değil");
  } else {
    if (data.quotes.length === 0) add("quotes listesi boş");
    const seen = new Set();
    data.quotes.forEach((quote, index) => {
      const where = `quotes[${index}]`;
      if (!quote || typeof quote !== "object") {
        add(`${where} nesne değil`);
        return;
      }
      if (!isText(quote.symbol)) add(`${where}.symbol yok`);
      // Aynı kod farklı borsalarda olabilir; benzersizlik BORSA:SEMBOL ile aranır.
      else {
        const key = isText(quote.exchange) ? `${quote.exchange}:${quote.symbol}` : quote.symbol;
        if (seen.has(key)) add(`${where}.symbol tekrar ediyor: ${key}`);
        else seen.add(key);
      }
      if (!isText(quote.name)) add(`${where}.name yok`);
      if (quote.exchange !== undefined && !isText(quote.exchange)) add(`${where}.exchange geçersiz`);
      if (quote.market !== undefined && !isText(quote.market)) add(`${where}.market geçersiz`);
      if (quote.currency !== undefined && !isText(quote.currency)) add(`${where}.currency geçersiz`);
      if (!isNum(quote.price) || quote.price <= 0) add(`${where}.price geçersiz`);
      if (!isNum(quote.changePct)) add(`${where}.changePct geçersiz`);
      if (!isText(quote.sector)) add(`${where}.sector yok`);
    });
  }

  if (!data.news || typeof data.news !== "object" || Array.isArray(data.news)) add("news nesne değil");
  return errors;
}

async function load(source) {
  if (source && !/^https?:/i.test(source)) {
    return JSON.parse(await readFile(source, "utf8"));
  }
  const urls = source
    ? [source]
    : [RAW_URL, MIRROR_URL].map((url) => `${url}?cb=${Date.now()}`);
  let lastError = null;
  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      lastError = error;
      console.warn(`[veri] ${url.split("?")[0]}: ${error.message}`);
    }
  }
  throw lastError ?? new Error("Veri dosyası okunamadı");
}

async function main() {
  const source = process.argv[2];
  let data;
  try {
    data = await load(source);
  } catch (error) {
    console.error(`[veri] HATA: ${error.message}`);
    process.exit(1);
  }

  const errors = validateSnapshot(data);
  if (errors.length) {
    console.error(`[veri] Şema denetimi başarısız (${errors.length} hata):`);
    for (const error of errors) console.error(`  - ${error}`);
    process.exit(1);
  }

  const ageMin = Math.round((Date.now() - data.lastSuccessAt) / 60_000);
  console.log(
    `[veri] Şema tamam: ${data.quotes.length} hisse, ${Object.keys(data.news).length} haber sembolü, ` +
      `başarısız tur ${data.failedTurns}, son başarılı tarama ${ageMin} dk önce`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
