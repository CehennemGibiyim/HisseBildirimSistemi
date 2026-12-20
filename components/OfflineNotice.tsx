"use client";

import { useEffect, useState } from "react";
import { timeAgo } from "@/lib/format";

interface Props {
  lastUpdated: number | null;
}

/** Ağ kesilince sayfanın üstünde kısa bir not ve anlık görüntünün yaşını gösterir; ağ gelince kalkar. */
export default function OfflineNotice({ lastUpdated }: Props) {
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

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
