/**
 * Portföy kayıtlarının Postgres deposu.
 * Yalnızca sunucu tarafında (route handler, script) kullanılır; istemci dosyasından içe aktarılmaz.
 */

import { Pool } from "pg";
import type { Position } from "@/lib/types";

interface PositionRow {
  symbol: string;
  shares: number;
  cost: number;
}

const globalForPg = globalThis as unknown as { portfolioPool?: Pool };

/** Süreç başına tek havuz; Next.js geliştirmede sıcak yeniden yüklemede aynı havuz paylaşılır. */
export function getPool(): Pool {
  if (!globalForPg.portfolioPool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("DATABASE_URL tanımlı değil");
    globalForPg.portfolioPool = new Pool({ connectionString, max: 5 });
  }
  return globalForPg.portfolioPool;
}

function toPosition(row: PositionRow): Position {
  return { symbol: row.symbol, shares: Number(row.shares), cost: Number(row.cost) };
}

/** Formdan ya da istek gövdesinden gelen pozisyonu doğrular ve normalleştirir. */
export function normalizePosition(input: unknown): Position | null {
  if (!input || typeof input !== "object") return null;
  const { symbol, shares, cost } = input as Record<string, unknown>;
  const ticker = typeof symbol === "string" ? symbol.trim().toUpperCase() : "";
  const shareCount = typeof shares === "number" ? shares : Number(shares);
  const unitCost = typeof cost === "number" ? cost : Number(cost);
  if (!/^[A-Z0-9.-]{1,12}$/.test(ticker)) return null;
  if (!Number.isFinite(shareCount) || shareCount <= 0) return null;
  if (!Number.isFinite(unitCost) || unitCost <= 0) return null;
  return { symbol: ticker, shares: shareCount, cost: unitCost };
}

export async function listPositions(): Promise<Position[]> {
  const result = await getPool().query<PositionRow>(
    "select symbol, shares, cost from portfolio_positions order by symbol asc",
  );
  return result.rows.map(toPosition);
}

export async function savePosition(position: Position): Promise<Position> {
  const result = await getPool().query<PositionRow>(
    `insert into portfolio_positions (symbol, shares, cost, updated_at)
     values ($1, $2, $3, now())
     on conflict (symbol) do update
       set shares = excluded.shares, cost = excluded.cost, updated_at = now()
     returning symbol, shares, cost`,
    [position.symbol, position.shares, position.cost],
  );
  return toPosition(result.rows[0]);
}

export async function deletePosition(symbol: string): Promise<void> {
  await getPool().query("delete from portfolio_positions where symbol = $1", [symbol]);
}
