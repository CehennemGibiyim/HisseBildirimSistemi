/* Nasdaq Sinyal Radarı — çevrimdışı destek */
const CACHE = "nasdaq-radar-v3";
const SCOPE = new URL(self.registration.scope).pathname.replace(/\/$/, "");
const SHELL = `${SCOPE}/`;
const DATA = `${SCOPE}/data/market.json`;
const MATCH = { ignoreSearch: true };
const STATIC_KEEP = [
  `${SCOPE}/manifest.webmanifest`,
  `${SCOPE}/icon.svg`,
  `${SCOPE}/icons/icon-192.png`,
  `${SCOPE}/icons/icon-512.png`,
];

/** Sorgu parametresini atıp önbellek anahtarını tek biçime getirir. */
function cacheKey(url) {
  const u = new URL(url, self.location.origin);
  u.search = "";
  u.hash = "";
  return u.href;
}

/**
 * Kabuktaki CSS/JS varlıklarını ve CSS'in işaret ettiği fontları önbelleğe alır.
 * Bu yapıya ait önbellek anahtarlarını döndürür; kabuk bulunamazsa null.
 */
async function precacheAssets(cache) {
  const shell = await cache.match(SHELL);
  if (!shell) return null;
  const shellUrl = new URL(SHELL, self.location.origin).href;
  const html = await shell.clone().text();
  const keep = new Set([cacheKey(SHELL), cacheKey(DATA), ...STATIC_KEEP.map((url) => cacheKey(url))]);
  const assets = new Set();
  const attr = /(?:src|href)="([^"]*\/_next\/static\/[^"]+)"/g;
  let m;
  while ((m = attr.exec(html))) {
    try {
      assets.add(new URL(m[1], shellUrl).href);
    } catch {
      /* geçersiz adres */
    }
  }
  for (const url of assets) keep.add(cacheKey(url));
  await Promise.allSettled([...assets].map((url) => cache.add(cacheKey(url))));

  const fonts = new Set();
  const cssReq = await cache.keys();
  for (const req of cssReq) {
    if (!/\.css$/.test(new URL(req.url).pathname)) continue;
    const res = await cache.match(req);
    if (!res) continue;
    const text = await res.clone().text();
    const ref = /url\(\s*["']?([^"')]+)["']?\s*\)/g;
    let r;
    while ((r = ref.exec(text))) {
      const value = r[1].trim();
      if (!value || value.startsWith("data:")) continue;
      try {
        const abs = new URL(value, req.url);
        if (abs.origin === self.location.origin) fonts.add(abs.href);
      } catch {
        /* geçersiz adres */
      }
    }
  }
  for (const url of fonts) keep.add(cacheKey(url));
  await Promise.allSettled([...fonts].map((url) => cache.add(cacheKey(url))));

  return keep;
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await Promise.all(
        [SHELL, DATA].map((url) => cache.add(new Request(url, { cache: "reload" })).catch(() => undefined)),
      );
      const keep = await precacheAssets(cache);
      if (!keep) return;
      // Önceki yayınlardan kalan eski adlı dosyaları sil; önbellek sonsuza dek büyümesin.
      const entries = await cache.keys();
      await Promise.all(
        entries.filter((req) => !keep.has(cacheKey(req.url))).map((req) => cache.delete(req)),
      );
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put(cacheKey(request.url), response.clone());
    return response;
  } catch {
    const cached = (await cache.match(request, MATCH)) || (await cache.match(SHELL));
    return cached || Response.error();
  }
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const key = cacheKey(request.url);
  const cached = await cache.match(key, MATCH);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && response.ok) cache.put(key, response.clone());
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const key = cacheKey(request.url);
  const cached = await cache.match(key, MATCH);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok) cache.put(key, response.clone());
      return response;
    })
    .catch(() => undefined);
  return cached || (await network) || Response.error();
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request));
    return;
  }

  if (url.pathname.includes("/_next/static/")) {
    event.respondWith(cacheFirst(request));
    return;
  }

  if (url.pathname.endsWith("/data/market.json")) {
    event.respondWith(staleWhileRevalidate(request));
    return;
  }

  if (/\.(css|js|woff2|png|svg|webmanifest)$/.test(url.pathname)) {
    event.respondWith(cacheFirst(request));
  }
});
