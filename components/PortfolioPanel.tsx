"use client";

import { useMemo, useState, type FormEvent } from "react";
import { fmtPct, fmtPrice, pctClass } from "@/lib/format";
import type { ScanQuote } from "@/lib/types";
import { usePortfolio } from "@/lib/portfolio";

interface Props {
  quotes: ScanQuote[];
  onSelect: (symbol: string) => void;
}

export default function PortfolioPanel({ quotes, onSelect }: Props) {
  const { positions, loading, error, add, remove } = usePortfolio();
  const [symbol, setSymbol] = useState("");
  const [shares, setShares] = useState("");
  const [cost, setCost] = useState("");

  const prices = useMemo(() => {
    // Aynı kod dünya taramasında birden çok borsada olabilir; ABD listelemesi yeğlenir.
    const map = new Map<string, number>();
    for (const quote of quotes) {
      if (!map.has(quote.symbol) || quote.market === "america") map.set(quote.symbol, quote.price);
    }
    return map;
  }, [quotes]);

  // Fiyatı taramada bulunmayan pozisyonlar toplam değere ve kâr/zarara katılmaz.
  let totalCost = 0;
  let totalValue = 0;
  let unpriced = 0;
  for (const position of positions) {
    const price = prices.get(position.symbol);
    if (price === undefined) {
      unpriced += 1;
      continue;
    }
    totalCost += position.shares * position.cost;
    totalValue += position.shares * price;
  }
  const hasPriced = totalCost > 0;
  const pl = totalValue - totalCost;
  const plPct = hasPriced ? (pl / totalCost) * 100 : 0;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const ticker = symbol.trim().toUpperCase();
    const shareCount = Number(shares.replace(",", "."));
    const unitCost = Number(cost.replace(",", "."));
    if (!ticker || !Number.isFinite(shareCount) || shareCount <= 0 || !Number.isFinite(unitCost) || unitCost <= 0) {
      return;
    }
    const saved = await add({ symbol: ticker, shares: shareCount, cost: unitCost });
    if (!saved) return;
    setSymbol("");
    setShares("");
    setCost("");
  };

  return (
    <section className="panel panel--portfolio">
      <header className="panel__head">
        <div>
          <h2 className="panel__title">Portföy</h2>
          <p className="panel__sub">
            {loading
              ? "Portföy yükleniyor…"
              : positions.length
                ? `${positions.length} pozisyon · Postgres'te saklanır`
                : "Maliyet gir, kâr/zararı izle"}
          </p>
        </div>
        {hasPriced && <span className={`portfolio__pl ${pctClass(plPct)}`}>{fmtPct(plPct, 1)}</span>}
      </header>

      <div className="portfolio__body">
        {loading && <p className="portfolio__empty">Portföy kayıtları yükleniyor…</p>}

        {error && (
          <p className="portfolio__empty" role="alert">
            {error}
          </p>
        )}

        {!loading && !error && positions.length === 0 && (
          <p className="portfolio__empty">
            Aşağıdan sembol, adet ve ortalama maliyet ekle. Değerleme her taramada canlı fiyatla güncellenir.
          </p>
        )}

        {positions.map((position) => {
          const price = prices.get(position.symbol) ?? 0;
          const value = price > 0 ? price * position.shares : 0;
          const diff = price > 0 ? ((price - position.cost) / position.cost) * 100 : 0;
          return (
            <div className="portfolio__row" key={position.symbol}>
              <button type="button" className="portfolio__sym" onClick={() => onSelect(position.symbol)}>
                <strong>{position.symbol}</strong>
                <span>
                  {position.shares.toLocaleString("tr-TR")} adet · {fmtPrice(position.cost)}
                </span>
              </button>
              <span className="portfolio__val">
                {price > 0 ? fmtPrice(value) : "—"}
                <span className={pctClass(diff)}>{price > 0 ? fmtPct(diff, 1) : "fiyat yok"}</span>
              </span>
              <button
                type="button"
                className="portfolio__remove"
                aria-label={`${position.symbol} pozisyonunu sil`}
                onClick={() => void remove(position.symbol)}
              >
                ×
              </button>
            </div>
          );
        })}

        {positions.length > 0 && (
          <div className="portfolio__total">
            <span>Toplam</span>
            <span>
              {hasPriced ? (
                <>
                  {fmtPrice(totalValue)} <em className={pctClass(plPct)}>{fmtPct(plPct, 1)}</em>
                </>
              ) : (
                "—"
              )}
            </span>
          </div>
        )}

        {unpriced > 0 && (
          <p className="portfolio__empty">
            {unpriced} pozisyonun fiyatı taramada bulunamadı; toplam değere ve kâr/zarara katılmadı.
          </p>
        )}
      </div>

      <form className="portfolio__form" onSubmit={submit}>
        <input
          value={symbol}
          onChange={(event) => setSymbol(event.target.value)}
          placeholder="Sembol"
          aria-label="Sembol"
          maxLength={8}
        />
        <input
          value={shares}
          onChange={(event) => setShares(event.target.value)}
          placeholder="Adet"
          aria-label="Adet"
          inputMode="decimal"
        />
        <input
          value={cost}
          onChange={(event) => setCost(event.target.value)}
          placeholder="Maliyet $"
          aria-label="Ortalama maliyet"
          inputMode="decimal"
        />
        <button type="submit">Ekle</button>
      </form>
    </section>
  );
}
