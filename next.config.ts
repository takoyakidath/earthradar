import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: {
    // Service Worker の URL に付けるバージョン。デプロイごとに変わり、古いキャッシュを破棄させる
    NEXT_PUBLIC_BUILD_ID: process.env.VERCEL_GIT_COMMIT_SHA ?? String(Date.now()),
  },
  async headers() {
    const week = [
      { key: "Cache-Control", value: "public, max-age=604800, stale-while-revalidate=2592000" },
    ];
    return [
      { source: "/intensity/:path*", headers: week },
      { source: "/icons/:path*", headers: week },
      { source: "/epicenter.png", headers: week },
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }] },
    ];
  },
};

export default nextConfig;
