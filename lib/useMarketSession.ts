"use client";

import { useEffect, useState } from "react";
import { serverNow } from "./clock";
import { marketSession } from "./session";
import type { MarketSession } from "./types";

/**
 * Seans durumu ve açılış/kapanış geri sayımı.
 * `active` olduğunda hemen hesaplanır; sayfa açıkken her dakika başında kendiliğinden
 * güncellenir (veri yüklemesini beklemez). Sekme yeniden görünür olunca da tazelenir.
 */
export function useMarketSession(active: boolean): MarketSession | null {
  const [session, setSession] = useState<MarketSession | null>(null);

  useEffect(() => {
    if (!active) {
      setSession(null);
      return;
    }

    // Saat cihazdan değil sunucudan alınır; cihazın saati yanlışsa da etiket doğru kalır.
    const tick = () => setSession(marketSession(new Date(serverNow())));
    tick();

    let interval: number | undefined;
    const first = window.setTimeout(() => {
      tick();
      interval = window.setInterval(tick, 60_000);
    }, 60_000 - (Date.now() % 60_000));

    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearTimeout(first);
      if (interval !== undefined) window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active]);

  return session;
}
