import type { P2PQuakeMessage } from "@/types";
import { parseP2PQuakeMessage } from "./guards";

const HISTORY_URL = "https://api.p2pquake.net/v2/history";
const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_RETRIES = 2;

export class P2PQuakeFetchError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
    readonly status?: number
  ) {
    super(message);
    this.name = "P2PQuakeFetchError";
  }
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface FetchHistoryOptions {
  codes?: number[];
  limit?: number;
  timeoutMs?: number;
  retries?: number;
}

export const fetchHistory = async ({
  codes = [551, 552, 556],
  limit = 30,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retries = DEFAULT_RETRIES,
}: FetchHistoryOptions = {}): Promise<P2PQuakeMessage[]> => {
  // P2PQuake は codes を配列パラメータとして期待する (codes=551&codes=552...)。
  // カンマ区切り (codes=551,552) は 400 Bad Request になる(実機で確認済み)。
  const params = new URLSearchParams();
  for (const code of codes) params.append("codes", String(code));
  params.set("limit", String(limit));
  const url = `${HISTORY_URL}?${params.toString()}`;
  let lastError: unknown;

  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const res = await fetch(url, { signal: controller.signal, cache: "no-store" });
      if (!res.ok) {
        throw new P2PQuakeFetchError(`P2PQuake responded with HTTP ${res.status}`, undefined, res.status);
      }
      const body: unknown = await res.json();
      if (!Array.isArray(body)) {
        throw new P2PQuakeFetchError("P2PQuake response body was not an array");
      }
      return body
        .map(parseP2PQuakeMessage)
        .filter((msg): msg is P2PQuakeMessage => msg !== null);
    } catch (error) {
      lastError = error;
      // 429 などの 4xx は再試行しても直らず、レート制限を悪化させるだけ
      if (error instanceof P2PQuakeFetchError && error.status && error.status < 500) break;
      if (attempt < retries) {
        await sleep(2 ** attempt * 500);
      }
    } finally {
      clearTimeout(timeout);
    }
  }

  throw new P2PQuakeFetchError("Failed to fetch P2PQuake history after retries", lastError);
};

const QUAKE_HISTORY_LIMIT = 30;

/**
 * 画面の初期表示に必要な履歴をまとめて取得する。
 * 件数の上限は種類をまたいで数えられるため、津波情報は余震の情報に押し出されないよう別に取得する。
 * 片方だけ失敗した場合は、取得できた分を partial: true で返す。
 */
export const fetchSnapshot = async (): Promise<{
  messages: P2PQuakeMessage[];
  partial: boolean;
}> => {
  const [quakesAndEews, tsunamis] = await Promise.allSettled([
    fetchHistory({ codes: [551, 556], limit: 100 }),
    fetchHistory({ codes: [552], limit: 1 }),
  ]);
  if (quakesAndEews.status === "rejected" && tsunamis.status === "rejected") {
    throw quakesAndEews.reason;
  }
  const messages: P2PQuakeMessage[] = [];
  if (quakesAndEews.status === "fulfilled") {
    let quakeCount = 0;
    for (const message of quakesAndEews.value) {
      if (message.code === 551 && ++quakeCount > QUAKE_HISTORY_LIMIT) continue;
      messages.push(message);
    }
  }
  if (tsunamis.status === "fulfilled") messages.push(...tsunamis.value);
  return {
    messages,
    partial: quakesAndEews.status === "rejected" || tsunamis.status === "rejected",
  };
};
