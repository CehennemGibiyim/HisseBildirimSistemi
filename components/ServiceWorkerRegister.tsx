"use client";

import { useEffect, useState } from "react";

/** Statik siteyi PWA olarak kaydeder; çevrimdışıyken son anlık görüntüyü gösterir. */
export default function ServiceWorkerRegister() {
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;

    const base = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
    // İlk kurulumda da kontrol devri olur; yalnızca gerçek güncellemede haber ver.
    const hadController = Boolean(navigator.serviceWorker.controller);
    const onControllerChange = () => {
      if (hadController) setUpdateReady(true);
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    const register = () => {
      void navigator.serviceWorker
        .register(`${base}/sw.js`, { scope: `${base}/`, updateViaCache: "none" })
        // Tarayıcı önbelleğindeki eski sw.js kullanılmasın: her açılışta dosya ağdan denetlenir.
        .then((registration) => registration.update())
        .catch(() => {
          /* desteklenmiyorsa sessizce geç */
        });
    };

    if (document.readyState === "complete") register();
    else window.addEventListener("load", register, { once: true });

    return () => navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
  }, []);

  if (!updateReady) return null;

  return (
    <div className="update-note" role="status" aria-live="polite">
      <span>Yeni sürüm hazır.</span>
      <button type="button" onClick={() => window.location.reload()}>
        Yenile
      </button>
    </div>
  );
}
