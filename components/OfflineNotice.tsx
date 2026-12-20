"use client";

import { useCallback, useEffect, useState } from "react";
import { timeAgo } from "@/lib/format";

interface Props {
  lastUpdated: number | null;
}

const PROBE_URL = "https://raw.githubusercontent.com/CehennemGibiyim/HisseBildirimSistemi/main/README.md";
const PROBE_TIMEOUT_MS = 4000;
const OFFLINE_RETRY_MS = 5000;
const ONLINE_CHECK_MS = 30_000;

/** Dış ağa küçük bir istek atar; yanıt gelmezse bağlantı yok sayılır. */
async function reachable(): Promise<boolean> {
  try {
    await fetch(PROBE_URL, {
      method: "HEAD",
      mode: "no-cors",
      cache: "no-store",
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return true;
  } catch {
    return false;
  }
}

/** Ağ kesilince sayfanın üstünde kısa bir not ve anlık görüntünün yaşını gösterir; ağ gelince kalkar. */
export default function OfflineNotice({ lastUpdated }: Props) {
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const check = useCallback(async () => {
    // Tarayıcı ağın olmadığını söylüyorsa denemeye gerek yok.
    if (navigator.onLine === false) {
      setOffline(true);
      return;
    }
    const ok = await reachable();
    setOffline(!ok);
  }, []);

  useEffect(() => {
    void check();

    const onOffline = () => setOffline(true);
    const onOnline = () => void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };

    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  // Çevrimdışıyken sık, çevrimiçiyken seyrek denetle.
  useEffect(() => {
    const id = window.setInterval(() => void check(), offline ? OFFLINE_RETRY_MS : ONLINE_CHECK_MS);
    return () => window.clearInterval(id);
  }, [offline, check]);

  // Not açıkken yaş etiketi tazelensin.
  useEffect(() => {
    if (!offline) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, [offline]);

  if (!offline) return null;

  const age = lastUpdated ? timeAgo(lastUpdated, now) : null;

  return (
    <div className="offline-note" role="status" aria-live="polite">
      <span className="offline-note__dot" aria-hidden="true" />
      <span className="offline-note__text">
        <strong>Çevrimdışı</strong> — son anlık görüntü{age ? ` · ${age}` : ""}
      </span>
    </div>
  );
}
