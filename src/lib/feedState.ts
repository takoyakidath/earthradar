import type { P2PQuakeMessage, JMAQuakeMessage, EewMessage, JMATsunamiMessage } from "@/types";
import { isJMAQuake, isEew, isJMATsunami } from "@/lib/p2pquake/guards";
import { getEewMaxScale, parseJst } from "@/utils";

const MAX_QUAKES_RETAINED = 50;
/** EEW を表示し続ける時間 */
export const EEW_DISPLAY_MS = 3 * 60 * 1000;
/** 解除報を取りこぼしたときに、何日も前の津波情報を出し続けないための上限 */
const TSUNAMI_MAX_AGE_MS = 48 * 60 * 60 * 1000;
/** 端末とサーバーの時刻差の推定誤差として許す範囲 */
const FUTURE_TOLERANCE_MS = 60 * 1000;

export interface ActiveEew {
  message: EewMessage;
  /** 端末の時計での表示期限(epoch ms) */
  expiresAt: number;
}

export interface FeedData {
  quakes: JMAQuakeMessage[];
  /** 表示中の EEW。別々の地震のものが同時に存在しうる(eventId ごとに1件、新しい順) */
  eews: ActiveEew[];
  /** 閉じた・取り消された EEW。serial と震度がともに上回る続報が来たときだけ再表示する */
  closedEews: Record<string, { serial: number; scale: number }>;
  /** 最後に受信した津波情報。古い情報で上書きしないよう、解除報も保持する */
  latestTsunami: JMATsunamiMessage | null;
  lastUpdatedAt: string | null;
}

export const initialFeedData: FeedData = {
  quakes: [],
  eews: [],
  closedEews: {},
  latestTsunami: null,
  lastUpdatedAt: null,
};

const mergeEew = (state: FeedData, message: EewMessage, expiresAt: number): FeedData => {
  const { eventId } = message.issue;
  const serial = Number(message.issue.serial) || 0;
  const others = state.eews.filter((eew) => eew.message.issue.eventId !== eventId);

  if (message.cancelled) {
    return {
      ...state,
      eews: others,
      closedEews: { ...state.closedEews, [eventId]: { serial: Infinity, scale: Infinity } },
    };
  }

  const closed = state.closedEews[eventId];
  if (closed && (serial <= closed.serial || getEewMaxScale(message).scale <= closed.scale)) {
    return state;
  }
  const current = state.eews.find((eew) => eew.message.issue.eventId === eventId);
  if (current && serial <= (Number(current.message.issue.serial) || 0)) return state;

  return { ...state, eews: [{ message, expiresAt }, ...others] };
};

/**
 * 1件のメッセージを状態にマージする。変化がなければ同じ参照を返す。
 * eewExpiresAt は EEW の表示期限(端末の時計)。
 */
export const mergeMessage = (
  state: FeedData,
  message: P2PQuakeMessage,
  eewExpiresAt: number
): FeedData => {
  let next = state;
  if (isJMAQuake(message)) {
    if (!state.quakes.some((quake) => quake.id === message.id)) {
      next = { ...state, quakes: [message, ...state.quakes].slice(0, MAX_QUAKES_RETAINED) };
    }
  } else if (isEew(message)) {
    next = mergeEew(state, message, eewExpiresAt);
  } else if (isJMATsunami(message)) {
    if (!state.latestTsunami || message.time > state.latestTsunami.time) {
      next = { ...state, latestTsunami: message };
    }
  }
  return next === state ? state : { ...next, lastUpdatedAt: new Date().toISOString() };
};

/** WebSocket で今届いたメッセージ。端末の時計がずれていても必ず表示する */
export const mergeLive = (state: FeedData, message: P2PQuakeMessage, now: number): FeedData =>
  mergeMessage(state, message, now + EEW_DISPLAY_MS);

/**
 * REST の履歴(順不同)をまとめてマージする。
 * 過去の EEW や津波情報を、いま発表されたもののように復元しない。
 * clockOffset は「サーバー時刻 - 端末時刻」(ms)。
 */
export const mergeHistory = (
  state: FeedData,
  messages: P2PQuakeMessage[],
  now: number,
  clockOffset = 0
): FeedData => {
  let next = state;
  for (const message of [...messages].sort((a, b) => a.time.localeCompare(b.time))) {
    let expiresAt = 0;
    if (isEew(message) && !message.cancelled) {
      const issuedAt = parseJst(message.issue.time) - clockOffset;
      expiresAt = issuedAt + EEW_DISPLAY_MS;
      if (!(expiresAt > now && issuedAt <= now + FUTURE_TOLERANCE_MS)) continue;
    }
    if (isJMATsunami(message) && !message.cancelled) {
      if (!(now + clockOffset - parseJst(message.time) <= TSUNAMI_MAX_AGE_MS)) continue;
    }
    next = mergeMessage(next, message, expiresAt);
  }
  if (next.quakes !== state.quakes) {
    // 取りこぼし分が、先に WebSocket で届いた新しい地震より前に来ないよう並べ直す
    next = { ...next, quakes: [...next.quakes].sort((a, b) => b.time.localeCompare(a.time)) };
  }
  return next;
};

export const expireEews = (state: FeedData, now: number): FeedData => {
  const eews = state.eews.filter((eew) => eew.expiresAt > now);
  return eews.length === state.eews.length ? state : { ...state, eews };
};

export const dismissEew = (state: FeedData, eventId: string): FeedData => {
  const target = state.eews.find((eew) => eew.message.issue.eventId === eventId);
  if (!target) return state;
  return {
    ...state,
    eews: state.eews.filter((eew) => eew !== target),
    closedEews: {
      ...state.closedEews,
      [eventId]: {
        serial: Number(target.message.issue.serial) || 0,
        scale: getEewMaxScale(target.message).scale,
      },
    },
  };
};
