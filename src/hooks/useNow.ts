"use client";

import { useEffect, useState } from "react";

const TICK_MS = 30 * 1000;

/** 「3分前」などの相対時刻が止まらないよう、定期的に更新される現在時刻を返す */
export const useNow = (): number => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = setInterval(tick, TICK_MS);
    // 背面ではタイマーが止まるため、復帰時にも更新する
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
};
