"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { P2PQuakeMessage, JMAQuakeMessage, EewMessage, JMATsunamiMessage } from "@/types";
import { isJMAQuake, isJMATsunami, parseP2PQuakeMessage } from "@/lib/p2pquake/guards";
import { createP2PQuakeSocket, type SocketStatus } from "@/lib/p2pquake/socket";
import {
  dismissEew as dismissEewState,
  expireEews,
  initialFeedData,
  mergeHistory,
  mergeLive,
  type FeedData,
} from "@/lib/feedState";
import { groupQuakes } from "@/lib/quakeGroups";
import {
  initAlertSound,
  playEewAlertSound,
  playTsunamiAlertSound,
  startEewAlarmLoop,
} from "@/lib/alertSound";
import { getEewMaxScale, parseJst } from "@/utils";

const FALLBACK_POLL_INTERVAL_MS = 5000;
const RETRY_INTERVAL_MS = 10000;
/** 起動時点でこれより前に発表されていた津波情報は、表示だけして音は鳴らさない */
const TSUNAMI_SOUND_MAX_AGE_MS = 10 * 60 * 1000;
/** P2PQuake の scale 値。45 = 震度5弱(気象庁 maxScale enum) */
const SEVERE_EEW_SCALE_THRESHOLD = 45;

/** 地震の履歴の取得状況。一度取得できたら、その後の失敗では戻らない */
export type HistoryStatus = "loading" | "loaded" | "failed";

export interface EarthquakeFeedState {
  /** 1つの地震につき1件(続報はまとめる)。発生の新しい順 */
  quakes: JMAQuakeMessage[];
  eews: EewMessage[];
  tsunami: JMATsunamiMessage | null;
  status: SocketStatus;
  historyStatus: HistoryStatus;
  lastUpdatedAt: string | null;
  selectedId: string | null;
}

export interface EarthquakeFeedActions {
  dismissEew: (eventId: string) => void;
  selectQuake: (id: string | null) => void;
}

export const useEarthquakeFeed = (): EarthquakeFeedState & EarthquakeFeedActions => {
  const [data, setData] = useState<FeedData>(initialFeedData);
  const [status, setStatus] = useState<SocketStatus>("connecting");
  const [historyStatus, setHistoryStatus] = useState<HistoryStatus>("loading");
  const [selectedId, selectQuake] = useState<string | null>(null);

  const historyLoadedRef = useRef(false);
  const announcedTsunamiIdRef = useRef<string | null>(null);
  const announcedEewIdsRef = useRef(new Set<string>());
  const stopAlarmRef = useRef<(() => void) | null>(null);

  /** 履歴を取り込む。一部でも取得できなかったら false を返す */
  const loadHistory = useCallback(async (signal?: AbortSignal): Promise<boolean> => {
    const markFailed = () =>
      setHistoryStatus((prev) => (prev === "loaded" ? prev : "failed"));
    try {
      // ブラウザの HTTP キャッシュに残った古い地震情報を最新として表示しないよう no-store にする
      const res = await fetch("/api/earthquakes", { signal, cache: "no-store" });
      if (!res.ok) {
        markFailed();
        return false;
      }
      const rawMessages: unknown[] = await res.json();
      const messages = rawMessages
        .map(parseP2PQuakeMessage)
        .filter((msg): msg is P2PQuakeMessage => msg !== null);

      const now = Date.now();
      const serverNow = Date.parse(res.headers.get("Date") ?? "");
      const clockOffset = Number.isNaN(serverNow) ? 0 : serverNow - now;

      if (!historyLoadedRef.current) {
        historyLoadedRef.current = true;
        const old = messages
          .filter(isJMATsunami)
          .sort((a, b) => b.time.localeCompare(a.time))[0];
        if (old && now + clockOffset - parseJst(old.time) > TSUNAMI_SOUND_MAX_AGE_MS) {
          announcedTsunamiIdRef.current = old.id;
        }
      }
      setData((prev) => mergeHistory(prev, messages, now, clockOffset));
      const complete = res.headers.get("X-Partial") === null;
      if (complete || messages.some(isJMAQuake)) setHistoryStatus("loaded");
      else markFailed();
      return complete;
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return true;
      console.error("[useEarthquakeFeed] history load failed", error);
      markFailed();
      return false;
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    // 発表中の津波情報などを見落とさないよう、取得できるまで再試行する
    const sync = async () => {
      clearTimeout(retryTimer);
      const complete = await loadHistory(controller.signal);
      if (complete || controller.signal.aborted) return;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(sync, RETRY_INTERVAL_MS);
    };
    sync();

    const stopAlertSoundInit = initAlertSound();

    // 切断中に流れた情報は WebSocket では再送されないため、再接続できたら履歴から補う
    let missedMessages = false;
    const socket = createP2PQuakeSocket({
      onMessage: (message) => setData((prev) => mergeLive(prev, message, Date.now())),
      onStatusChange: (next) => {
        setStatus(next);
        if (next !== "live") {
          missedMessages = true;
        } else if (missedMessages) {
          missedMessages = false;
          sync();
        }
      },
    });

    // スマホでは背面に回ると接続が切れる。復帰時は即座につなぎ直し、その間の取りこぼしも補う
    const resume = (event: Event) => {
      if (document.visibilityState !== "visible") return;
      // 背面で止まっていた間に期限切れになった EEW を先に消す
      setData((prev) => expireEews(prev, Date.now()));
      if (!navigator.onLine) return;
      socket.reconnectNow({ networkChanged: event.type === "online" });
      sync();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);

    return () => {
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
      clearTimeout(retryTimer);
      controller.abort();
      socket.close();
      stopAlertSoundInit();
    };
  }, [loadHistory]);

  useEffect(() => {
    if (status !== "degraded") return;
    const controller = new AbortController();
    loadHistory(controller.signal);
    const timer = setInterval(() => loadHistory(controller.signal), FALLBACK_POLL_INTERVAL_MS);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [status, loadHistory]);

  // 次に期限が来る EEW を消す
  useEffect(() => {
    if (data.eews.length === 0) return;
    const nextExpiry = Math.min(...data.eews.map((eew) => eew.expiresAt));
    const timer = setTimeout(
      () => setData((prev) => expireEews(prev, Date.now())),
      Math.max(0, nextExpiry - Date.now()) + 50
    );
    return () => clearTimeout(timer);
  }, [data.eews]);

  // 通知音は WebSocket・ポーリングのどちらで届いても鳴るよう、状態の変化から鳴らす
  useEffect(() => {
    const announced = announcedEewIdsRef.current;
    const isNew = data.eews.some((eew) => !announced.has(eew.message.issue.eventId));
    for (const eew of data.eews) announced.add(eew.message.issue.eventId);

    const severe = data.eews.some(
      (eew) => getEewMaxScale(eew.message).scale >= SEVERE_EEW_SCALE_THRESHOLD
    );
    if (severe && !stopAlarmRef.current) {
      stopAlarmRef.current = startEewAlarmLoop(); // 開始時に1回鳴る
      return;
    }
    if (!severe) {
      stopAlarmRef.current?.();
      stopAlarmRef.current = null;
    }
    // 同じ地震の続報(serial違い)で毎回鳴らさないよう、eventId単位で1回だけ通知する
    if (isNew) playEewAlertSound();
  }, [data.eews]);

  const { latestTsunami } = data;
  useEffect(() => {
    if (!latestTsunami || latestTsunami.cancelled) return;
    if (announcedTsunamiIdRef.current === latestTsunami.id) return;
    announcedTsunamiIdRef.current = latestTsunami.id;
    playTsunamiAlertSound();
  }, [latestTsunami]);

  useEffect(
    () => () => {
      stopAlarmRef.current?.();
      stopAlarmRef.current = null;
    },
    []
  );

  const quakes = useMemo(() => groupQuakes(data.quakes), [data.quakes]);

  // 過去の地震を選んだままでも、新しい地震が起きたら地図をそちらへ切り替える
  const newestQuakeId = quakes[0]?.id;
  useEffect(() => selectQuake(null), [newestQuakeId]);

  const dismissEew = useCallback((eventId: string) => {
    setData((prev) => dismissEewState(prev, eventId));
  }, []);

  return {
    quakes,
    eews: data.eews.map((eew) => eew.message),
    tsunami: latestTsunami?.cancelled ? null : latestTsunami,
    status,
    historyStatus,
    lastUpdatedAt: data.lastUpdatedAt,
    selectedId,
    dismissEew,
    selectQuake,
  };
};
