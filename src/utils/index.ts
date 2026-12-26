import type { JMAQuakeMessage, EarthquakeData, EewMessage } from "@/types";
import { SEVERITY_LEVELS, SEVERITY_UNKNOWN, type SeverityMeta } from "@/constants";

/** 文字列から空白文字(全角・半角)を削除して正規化 */
export const normalize = (s: string): string => s.replace(/\s|　/g, "").trim();

/** P2PQuake の時刻("2026/12/25 21:53:48.123", JST)を epoch ms に変換する */
export const parseJst = (time: string): number =>
  new Date(`${time.replace(/\//g, "-").replace(" ", "T")}+09:00`).getTime();

/** scaleTo がこの値のときは「scaleFrom 程度以上」を表す(上限なし) */
const SCALE_TO_OR_MORE = 99;

/** EEW の予想最大震度。orMore は「程度以上」(上限不明)を表す */
export const getEewMaxScale = (eew: EewMessage): { scale: number; orMore: boolean } => {
  let result = { scale: -1, orMore: false };
  for (const area of eew.areas) {
    const orMore = area.scaleTo === SCALE_TO_OR_MORE;
    const scale = orMore ? area.scaleFrom : area.scaleTo;
    if (scale > result.scale) result = { scale, orMore };
    else if (scale === result.scale && orMore) result = { scale, orMore };
  }
  return result;
};

/** 気象庁 maxScale の公式enum(-1,10,20,30,40,45,50,55,60,70)に対応する震度テキスト。
 * 46 は観測点だけに使われる「5弱以上と推定されるが未入手」 */
const maxScaleTextMap: Record<number, string> = {
  10: "震度1",
  20: "震度2",
  30: "震度3",
  40: "震度4",
  45: "震度5弱",
  46: "震度5弱以上(推定)",
  50: "震度5強",
  55: "震度6弱",
  60: "震度6強",
  70: "震度7",
};

export const convertMaxScaleToText = (scale: number): string | undefined => maxScaleTextMap[scale];

/** 震度テキスト("震度5弱"など)から、地図と共通のカラースケール定義を引く */
export const getSeverityMeta = (intensity?: string): SeverityMeta => {
  if (!intensity) return SEVERITY_UNKNOWN;
  const match = SEVERITY_LEVELS.find((level) => intensity.includes(level.label));
  return match ?? SEVERITY_UNKNOWN;
};

/** 相対時刻表示("たった今" / "3分前" / "2時間前")。24時間以上前は絶対日時にフォールバック */
export const formatRelativeTime = (iso: string, now: number = Date.now()): string => {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const diffSec = Math.max(0, Math.floor((now - then) / 1000));

  if (diffSec < 60) return "たった今";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}分前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}時間前`;

  return new Date(iso).toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
};

/** P2PQuake は震源情報がないとき、マグニチュードと深さに -1 を返す */
export const formatMagnitude = (magnitude?: number): string =>
  magnitude === undefined || magnitude < 0 ? "不明" : `M${magnitude.toFixed(1)}`;

/** 深さ 0 は「ごく浅い」を表す */
export const formatDepth = (depth?: number): string => {
  if (depth === undefined || depth < 0) return "不明";
  return depth === 0 ? "ごく浅い" : `${depth}km`;
};

const toIso = (jst: string): string => {
  const time = parseJst(jst);
  return Number.isNaN(time) ? "" : new Date(time).toISOString();
};

export const convertToCardData = (message: JMAQuakeMessage): EarthquakeData => ({
  id: message.id,
  date: toIso(message.earthquake.time),
  location: message.earthquake.hypocenter?.name || "震源を調査中",
  magnitude: formatMagnitude(message.earthquake.hypocenter?.magnitude),
  depth: formatDepth(message.earthquake.hypocenter?.depth),
  intensity: convertMaxScaleToText(message.earthquake.maxScale),
  tsunami:
    message.earthquake.domesticTsunami === "Warning" ||
    message.earthquake.domesticTsunami === "Watch",
});
