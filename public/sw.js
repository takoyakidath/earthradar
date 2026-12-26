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

/** 保存は応答を返したあとに行う。容量不足などで保存に失敗しても、取得できた応答は必ず使う */
const saveLater = (event, key, response) => {
  if (!response.ok) return;
  const copy = response.clone();
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.put(key, copy))
      .catch(() => {})
  );
};

const fromCache = async (key) => {
  try {
    return await (await caches.open(CACHE)).match(key);
  } catch {
    return undefined;
  }
};

const cacheFirst = async (event, request) => {
  const cached = await fromCache(request);
  if (cached) return cached;
  const response = await fetch(request);
  saveLater(event, request, response);
  return response;
};

/** 地震直後の混雑で応答が返らないときに、保存済みの画面へ切り替えるまでの時間 */
const PAGE_TIMEOUT_MS = 3000;

const pageNetworkFirst = async (event, request) => {
  const network = fetch(request).then((response) => {
    saveLater(event, "/", response);
    return response;
  });
  // 時間切れで保存済みの画面を返したあとも、取得と保存を続けさせる
  event.waitUntil(network.catch(() => {}));

  const timeout = new Promise((resolve) => setTimeout(resolve, PAGE_TIMEOUT_MS));
  const response = await Promise.race([network.catch(() => undefined), timeout]);
  return response ?? (await fromCache("/")) ?? network;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate" && url.origin === self.location.origin && url.pathname === "/") {
    event.respondWith(pageNetworkFirst(event, request));
  } else if (isStatic(url)) {
    event.respondWith(cacheFirst(event, request));
  }
});

// SW が有効になる前に読み込まれた JS や地図データは、ページから URL を受け取って保存する
self.addEventListener("message", (event) => {
  if (event.data?.type !== "CACHE_URLS") return;
  const urls = event.data.urls.filter((url) => isStatic(new URL(url)));
  event.waitUntil(Promise.allSettled(urls.map((url) => cacheFirst(event, new Request(url)))));
});
