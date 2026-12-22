"use client";

import { useMemo, useState } from "react";
import RangeBar from "./RangeBar";
import PortfolioPanel from "./PortfolioPanel";
import { fmtPct, fmtPrice, pctClass, streakLabel } from "@/lib/format";
import { marketLabel } from "@/lib/markets";
import type { ScanQuote, Signal } from "@/lib/types";
import { useWatchlist } from "@/lib/watchlist";

interface Props {
  quotes: ScanQuote[];
  signals: Signal[];
  totalScanned: number;
  exchange: string;
  selected: string;
  onSelect: (symbol: string) => void;
}

export default function MoversTable({ quotes, signals, totalScanned, exchange, selected, onSelect }: Props) {
  const flagged = useMemo(() => new Set(signals.map((signal) => signal.key)), [signals]);
  const { list, toggle, has } = useWatchlist();
  const [onlyWatch, setOnlyWatch] = useState(false);

  const visible = useMemo(
    () => (onlyWatch ? quotes.filter((quote) => list.includes(quote.key)) : quotes),
    [onlyWatch, quotes, list],
  );

  return (
    <>
      <section className="panel panel--movers">
        <header className="panel__head">
          <div>
            <h2 className="panel__title">Yükselenler</h2>
            <p className="panel__sub">
              {totalScanned.toLocaleString("tr-TR")} hisse tarandı
              {exchange === "ALL" ? " · dünya geneli" : ` · ${marketLabel(exchange)}`}
            </p>
          </div>
          <div className="movers__tools">
            <button
              type="button"
              className={`filter-chip${onlyWatch ? " is-on" : ""}`}
              aria-pressed={onlyWatch}
              onClick={() => setOnlyWatch((value) => !value)}
            >
              ★ Takip{list.length ? ` (${list.length})` : ""}
            </button>
            <span className="panel__hint">canlı</span>
          </div>
        </header>

        <div className="movers">
          <div className="movers__labels">
            <span>#</span>
            <span>Hisse</span>
            <span>Fiyat</span>
            <span>Değişim</span>
          </div>

          <div className="movers__body">
            {visible.length === 0 && (
              <div className="movers__loading">
                {onlyWatch
                  ? "Takip listesi boş. Yıldıza dokunarak hisse ekle."
                  : totalScanned > 0
                    ? "Bu listede gösterilecek hisse yok."
                    : "Tarama başlatılıyor…"}
              </div>
            )}

            {visible.map((quote, index) => (
              <div
                key={quote.key}
                role="button"
                tabIndex={0}
                className={`mover${selected === quote.key ? " is-selected" : ""}`}
                onClick={() => onSelect(quote.key)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    onSelect(quote.key);
                  }
                }}
              >
                <span className="mover__rank">{index + 1}</span>
                <span className="mover__id">
                  <span className="mover__sym">
                    {quote.symbol}
                    {flagged.has(quote.key) && <span className="mover__flag" title="Eşik üstü sinyal" />}
                    {(quote.streak ?? 0) >= 2 && <span className="streak">{streakLabel(quote.streak ?? 0)}</span>}
                    <button
                      type="button"
                      className={`mover__star${has(quote.key) ? " is-on" : ""}`}
                      aria-pressed={has(quote.key)}
                      aria-label={has(quote.key) ? `${quote.symbol} takipten çıkar` : `${quote.symbol} takibe al`}
                      onClick={(event) => {
                        event.stopPropagation();
                        toggle(quote.key);
                      }}
                    >
                      ★
                    </button>
                  </span>
                  <span className="mover__name">
                    <em
                      style={{
                        display: "inline-block",
                        marginRight: 5,
                        padding: "0 4px",
                        borderRadius: 4,
                        background: "rgba(255, 255, 255, 0.07)",
                        color: "var(--text-2)",
                        fontFamily: "var(--mono)",
                        fontSize: 9,
                        fontStyle: "normal",
                        letterSpacing: "0.04em",
                        verticalAlign: "1px",
                      }}
                    >
                      {quote.exchange}
                    </em>
                    {quote.name}
                  </span>
                </span>
                <span className="mover__price">{fmtPrice(quote.price, quote.currency)}</span>
                <span className={`mover__chg ${pctClass(quote.changePct)}`}>{fmtPct(quote.changePct, 1)}</span>
                <span className="mover__range">
                  <RangeBar pos={quote.rangePos} hot={flagged.has(quote.key)} />
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <PortfolioPanel quotes={quotes} onSelect={onSelect} />
    </>
  );
}
