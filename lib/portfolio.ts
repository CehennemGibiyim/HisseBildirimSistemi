"use client";

import { useCallback, useEffect, useState } from "react";
import type { Position } from "@/lib/types";

/** Portföy kayıtları sunucudaki Postgres tablosunda tutulur. */
const ENDPOINT = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/portfolio`;

async function readError(res: Response, fallback: string): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown };
    if (typeof body.error === "string" && body.error) return body.error;
  } catch {
    /* gövde yoksa varsayılan mesaj kullanılır */
  }
  return fallback;
}

export function usePortfolio() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(ENDPOINT, { cache: "no-store" });
        if (!res.ok) throw new Error(await readError(res, "Portföy kayıtları okunamadı"));
        const body = (await res.json()) as { positions?: Position[] };
        if (!active) return;
        setPositions(Array.isArray(body.positions) ? body.positions : []);
        setError(null);
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Portföy kayıtları okunamadı");
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const add = useCallback(async (position: Position): Promise<boolean> => {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(position),
      });
      if (!res.ok) throw new Error(await readError(res, "Pozisyon kaydedilemedi"));
      const body = (await res.json()) as { position?: Position };
      const saved = body.position ?? position;
      setPositions((current) =>
        [...current.filter((item) => item.symbol !== saved.symbol), saved].sort((a, b) =>
          a.symbol.localeCompare(b.symbol),
        ),
      );
      setError(null);
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pozisyon kaydedilemedi");
      return false;
    }
  }, []);

  const remove = useCallback(async (symbol: string): Promise<void> => {
    try {
      const res = await fetch(`${ENDPOINT}?symbol=${encodeURIComponent(symbol)}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res, "Pozisyon silinemedi"));
      setPositions((current) => current.filter((item) => item.symbol !== symbol));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pozisyon silinemedi");
    }
  }, []);

  return { positions, loading, error, add, remove };
}
