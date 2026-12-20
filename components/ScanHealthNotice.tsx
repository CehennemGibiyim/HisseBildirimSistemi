"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { serverNow } from "@/lib/clock";
import { timeAgo } from "@/lib/format";
import {
  getScanHealth,
  SCAN_FAIL_WARN_MS,
  SCAN_FAIL_WARN_TURNS,
  subscribeScanHealth,
} from "@/lib/scan-health";

/**
 * Tarama sağlığı şeridi: son başarılı tarama zamanı ve üst üste başarısız tur sayısı.
 * Tarama uzun süredir başarısızsa uyarı tonuna döner. Yaş sunucu saatinden hesaplanır.
 */
export default function ScanHealthNotice() {
  const health = useSyncExternalStore(subscribeScanHealth, getScanHealth, () => null);
  const [mounted, setMounted] = useState(false);
  const [now, setNow] = useState(0);

  useEffect(() => {
    setMounted(true);
    setNow(serverNow());
    const id = window.setInterval(() => setNow(serverNow()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  if (!mounted || !health) return null;

  const current = now || serverNow();
  const ageMs = Math.max(0, current - health.lastSuccessAt);
  const age = timeAgo(health.lastSuccessAt, current);
  const failing =
    health.failedTurns >= SCAN_FAIL_WARN_TURNS ||
    (health.failedTurns > 0 && ageMs >= SCAN_FAIL_WARN_MS);

  return (
    <div
      className={`scan-health${failing ? " scan-health--warn" : ""}`}
      role={failing ? "alert" : "status"}
    >
      <span className="scan-health__dot" aria-hidden="true" />
      <span className="scan-health__text">
        {failing ? (
          <>
            <strong>Tarama sorunu:</strong> son {health.failedTurns} tur başarısız · son başarılı
            tarama {age}. Fiyatlar gecikmiş olabilir.
          </>
        ) : (
          <>
            Son başarılı tarama {age} · başarısız tur {health.failedTurns}
          </>
        )}
      </span>
    </div>
  );
}
