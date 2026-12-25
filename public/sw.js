// EarthRadar Service Worker
// 画面・地図データはキャッシュするが、地震情報(/api/*, P2P地震情報)は決してキャッシュしない。
// 古い地震情報や緊急地震速報を最新のものとして見せないため。
const VERSION = new URL(self.location.href).searchParams.get("v") ?? "dev";
const PREFIX = "earthradar-";
const CACHE = PREFIX + VERSION;

const INTENSITY = ["1", "2", "3", "4", "50", "55", "60", "65", "7", "_"];
const PRECACHE = ["/", "/epicenter.png", ...INTENSITY.map((n) => `/intensity/jqk_int${n}.png`)];

const isStatic = (url) =>
  url.origin === self.location.origin &&
  (url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/intensity/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/epicenter.png");

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((key) => key.startsWith(PREFIX) && key !== CACHE).map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

const cacheFirst = async (request) => {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) await cache.put(request, response.clone());
  return response;
};

const pageNetworkFirst = async (request) => {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put("/", response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match("/");
    if (cached) return cached;
    throw error;
  }
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate" && url.origin === self.location.origin && url.pathname === "/") {
    event.respondWith(pageNetworkFirst(request));
  } else if (isStatic(url)) {
    event.respondWith(cacheFirst(request));
  }
});

// 初回訪問では SW が有効になる前に JS や地図データが読み込まれるため、ページから URL を受け取って保存する
self.addEventListener("message", (event) => {
  if (event.data?.type !== "CACHE_URLS") return;
  const urls = event.data.urls.filter((url) => isStatic(new URL(url)));
  event.waitUntil(Promise.allSettled(urls.map((url) => cacheFirst(new Request(url)))));
});
