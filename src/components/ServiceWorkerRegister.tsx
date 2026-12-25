"use client";

import { useEffect } from "react";

export default function ServiceWorkerRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    let observer: PerformanceObserver | null = null;
    let cancelled = false;

    navigator.serviceWorker
      .register(`/sw.js?v=${process.env.NEXT_PUBLIC_BUILD_ID}`)
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        if (cancelled) return;
        // SW の制御下に入る前に読み込んだ静的ファイルも、オフライン用に保存させる
        observer = new PerformanceObserver((list) => {
          const urls = list
            .getEntries()
            .map((entry) => entry.name)
            .filter((name) => name.startsWith(`${location.origin}/_next/static/`));
          if (urls.length > 0) registration.active?.postMessage({ type: "CACHE_URLS", urls });
        });
        observer.observe({ type: "resource", buffered: true });
      })
      .catch((error) => console.error("[ServiceWorker] registration failed", error));

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, []);

  return null;
}
