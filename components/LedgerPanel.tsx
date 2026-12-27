"use client";

import { useMemo } from "react";
import { fmtPct, pctClass } from "@/lib/format";
import { marketLabel } from "@/lib/markets";
import type { LedgerOutcome, SignalLedger } from "@/lib/types";

interface Props {
  ledger: SignalLedger | null;
  selected: string;
  onSelect: (key: string) => void;
}

function fmtDay(timestamp: number): string {
  if (!timestamp) return "—";
  return new Date(timestamp).toLocaleDateString("tr-TR", { day: "2-digit", month: "short" });
}

/** Ölçüm yoksa "ölçülemedi", henüz vadesi gelmediyse "bekliyor" yazılır. */
function outcomeText(pct: number | null, missed: boolean): string {
  if (pct !== null) return fmtPct(pct, 1);
  return missed ? "ölçülemedi" : "bekliyor";
}

function OutcomeCard({ title, outcome }: { title: string; outcome: LedgerOutcome }) {
  const measured = outcome.count > 0;
  return (
    <div className="ledger__card">
      <span className="ledger__card-title">{title}</span>
      <span className={`ledger__card-value${measured ? ` ${pctClass(outcome.avgPct)}` : ""}`}>
        {measured ? fmtPct(outcome.avgPct, 1) : "—"}
      </span>
      <span className="ledger__card-foot">
        {measured
          ? `${outcome.count} ölçüm · isabet %${Math.round(outcome.hitRatePct)} · medyan ${fmtPct(outcome.medianPct, 1)}`
          : outcome.missed > 0
            ? `${outcome.missed} kayıt ölçülemedi`
            : "ölçüm bekleniyor"}
        {measured && outcome.missed > 0 ? ` · ${outcome.missed} ölçülemedi` : ""}
      </span>
    </div>
  );
}

export default function LedgerPanel({ ledger, selected, onSelect }: Props) {
  const entries = useMemo(() => (ledger?.entries ?? []).slice(0, 10), [ledger]);
  const minChange = ledger?.minChange ?? 20;

  return (
    <section className="panel panel--ledger">
      <header className="panel__head">
        <div>
          <h2 className="panel__title">Sinyal İsabet Defteri</h2>
          <p className="panel__sub">
            Günlük %{minChange}–%100 arası hareketler kaydedilir; ince piyasa ve tezgah üstü listeler elenir, aynı
            şirket günde bir kez girer. Getiri, sinyalden 1 gün ve 7 gün sonraki ilk fiyatla ölçülür.
          </p>
        </div>
        {ledger && ledger.total > 0 ? <span className="panel__hint">son {ledger.total} kayıt</span> : null}
      </header>

      {!ledger || ledger.total === 0 ? (
        <p className="ledger__empty">
          Defter ilk sinyalden sonra dolar. Kayıtlar tarama turunda sunucuda tutulur; sonraki gün ve sonraki hafta
          ölçümleri burada görünür.
        </p>
      ) : (
        <>
          <div className="ledger__cards">
            <OutcomeCard title="Sonraki gün ortalaması" outcome={ledger.day} />
            <OutcomeCard title="Sonraki hafta ortalaması" outcome={ledger.week} />
          </div>

          <div className="ledger__rows">
            {entries.map((entry) => (
              <button
                key={`${entry.key}-${entry.day}`}
                type="button"
                className={`ledger__row${selected === entry.key ? " is-selected" : ""}`}
                onClick={() => onSelect(entry.key)}
                title={`${entry.name} · ${entry.symbol}`}
              >
                <span className="ledger__id">
                  <strong>{entry.symbol}</strong>
                  <em>
                    {entry.exchange}
                    {entry.market ? ` · ${marketLabel(entry.market)}` : ""} · {fmtDay(entry.firedAt)}
                  </em>
                </span>
                <span className="ledger__cell">
                  <em>Sinyal</em>
                  <strong className="is-up">{fmtPct(entry.changePct, 1)}</strong>
                </span>
                <span className="ledger__cell">
                  <em>Sonraki gün</em>
                  <strong className={entry.dayPct === null ? "" : pctClass(entry.dayPct)}>
                    {outcomeText(entry.dayPct, entry.dayMissed)}
                  </strong>
                </span>
                <span className="ledger__cell">
                  <em>Sonraki hafta</em>
                  <strong className={entry.weekPct === null ? "" : pctClass(entry.weekPct)}>
                    {outcomeText(entry.weekPct, entry.weekMissed)}
                  </strong>
                </span>
              </button>
            ))}
          </div>

          <p className="ledger__note">
            Getiriler sinyal anındaki fiyata göredir. Sonraki gün 24 saat, sonraki hafta 7 gün sonraki ilk tarama
            fiyatıdır. Fiyatı bulunamayan kayıt "ölçülemedi" olur ve isabet oranına girmez. Son 10 kayıt gösterilir;
            bir hisseye dokununca grafiği açılır.
          </p>
        </>
      )}
    </section>
  );
}
