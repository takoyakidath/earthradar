"use client";

import { useEffect } from "react";

const staticUrls = (entries: PerformanceEntry[]): string[] =>
  entries
    .map((entry) => entry.name)
    .filter((name) => name.startsWith(`${location.origin}/_next/static/`));

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    const container = navigator.serviceWorker;

    const cacheUrls = (entries: PerformanceEntry[]) => {
      const urls = staticUrls(entries);
      if (urls.length > 0) container.controller?.postMessage({ type: "CACHE_URLS", urls });
    };
    // 新しい SW は古いキャッシュを破棄するため、切り替わるたびに(初回の有効化も含む)
    // このページで読み込み済みの静的ファイルを保存し直させる
    const cacheAll = () => cacheUrls(performance.getEntriesByType("resource"));
    container.addEventListener("controllerchange", cacheAll);
    const observer = new PerformanceObserver((list) => cacheUrls(list.getEntries()));
    observer.observe({ type: "resource", buffered: true });

    container
      .register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID}`)
      .catch((error) => console.error("[ServiceWorker] registration failed", error));

    return () => {
      container.removeEventListener("controllerchange", cacheAll);
      observer.disconnect();
    };
  }, []);

  return null;
}
