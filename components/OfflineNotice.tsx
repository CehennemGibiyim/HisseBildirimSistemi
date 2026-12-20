"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { timeAgo } from "@/lib/format";
import { probeLive, wasLiveReachable } from "@/lib/snapshot";

interface Props {
  lastUpdated: number | null;
  /** Bağlantı geri geldiğinde bir kez çağrılır; verileri hemen tazelemek için. */
  onReconnect?: () => void | Promise<void>;
  /** Çevrimdışı durumu değiştikçe çağrılır; üst katman uyarıları buna göre gösterir. */
  onStatusChange?: (offline: boolean) => void;
}

const PROBE_TIMEOUT_MS = 4000;
const OFFLINE_RETRY_MS = 5000;
const ONLINE_CHECK_MS = 30_000;

/** Ağ kesilince sayfanın üstünde kısa bir not ve anlık görüntünün yaşını gösterir; ağ gelince kalkar. */
export default function OfflineNotice({ lastUpdated, onReconnect, onStatusChange }: Props) {
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const offlineRef = useRef(false);
  const reconnectRef = useRef(onReconnect);
  reconnectRef.current = onReconnect;
  const statusRef = useRef(onStatusChange);
  statusRef.current = onStatusChange;

  const markOffline = useCallback(() => {
    offlineRef.current = true;
    setOffline(true);
  }, []);

  const check = useCallback(async () => {
    // Tarayıcı ağın olmadığını söylüyorsa denemeye gerek yok.
    if (navigator.onLine === false) {
      markOffline();
      return;
    }
    // Yoklama iki canlı veri kaynağını da dener: GitHub ve ayna.
    const ok = await probeLive(PROBE_TIMEOUT_MS);
    if (!ok) {
      markOffline();
      return;
    }
    if (offlineRef.current) {
      offlineRef.current = false;
      setOffline(false);
      // Canlı veri zaten yeni geldiyse boşuna ikinci kez yükleme yapma.
      if (!wasLiveReachable()) void reconnectRef.current?.();
    }
  }, [markOffline]);

  // Veri canlı kaynaktan (GitHub ya da ayna) geldiyse not gerekmez; bağlantı var demektir.
  useEffect(() => {
    if (!lastUpdated || !wasLiveReachable()) return;
    offlineRef.current = false;
    setOffline(false);
  }, [lastUpdated]);

  useEffect(() => {
    void check();

    const onOffline = () => markOffline();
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
  }, [check, markOffline]);

  // Çevrimdışıyken sık, çevrimiçiyken seyrek denetle.
  useEffect(() => {
    const id = window.setInterval(() => void check(), offline ? OFFLINE_RETRY_MS : ONLINE_CHECK_MS);
    return () => window.clearInterval(id);
  }, [offline, check]);

  useEffect(() => {
    statusRef.current?.(offline);
  }, [offline]);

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
