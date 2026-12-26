import type { P2PQuakeMessage } from "@/types";
import { parseP2PQuakeMessage } from "./guards";

const WS_URL = "wss://api.p2pquake.net/v2/ws";
const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;
/** これだけ続けて失敗したら REST ポーリングに切り替える。1回だけの切断(定期的な切断など)では切り替えない */
const DEGRADE_AFTER_ATTEMPTS = 2;
/** パケットを黙って捨てるネットワークでは onclose がなかなか来ないため、自前で打ち切る */
const CONNECT_TIMEOUT_MS = 10000;
/** 接続直後に切られ続ける場合にバックオフを効かせるため、これだけ保てて初めて成功とみなす */
const STABLE_AFTER_MS = 10000;
/** 正常時でも3分程度は何も届かないことがある。それを大きく超えたら切れているとみなす */
const IDLE_TIMEOUT_MS = 6 * 60 * 1000;
/** 画面の復帰時に、これより長く何も届いていない接続は切れているかもしれないので作り直す */
const RESUME_IDLE_MS = 30 * 1000;

export type SocketStatus = "connecting" | "live" | "degraded" | "closed";

interface P2PQuakeSocketHandlers {
  onMessage: (message: P2PQuakeMessage) => void;
  onStatusChange: (status: SocketStatus) => void;
}

export interface P2PQuakeSocket {
  close: () => void;
  /**
   * 画面の復帰時などに呼ぶ。再接続待ちならすぐにつなぎ、しばらく無通信の接続は作り直す。
   * networkChanged: 回線が変わったとき。接続中・無通信かどうかを問わず作り直す。
   */
  reconnectNow: (options?: { networkChanged?: boolean }) => void;
}

type Timer = ReturnType<typeof setTimeout>;

export const createP2PQuakeSocket = (handlers: P2PQuakeSocketHandlers): P2PQuakeSocket => {
  let ws: WebSocket | null = null;
  let attempt = 0;
  let opened = false;
  let lastActivityAt = 0;
  let reconnectTimer: Timer | undefined;
  let connectTimer: Timer | undefined;
  let stableTimer: Timer | undefined;
  let idleTimer: Timer | undefined;
  let closedByCaller = false;

  /** 今の接続を手放す。切れた接続は onclose が遅れて届くことがあるため、先にハンドラーを外す */
  const discard = () => {
    clearTimeout(reconnectTimer);
    clearTimeout(connectTimer);
    clearTimeout(stableTimer);
    clearTimeout(idleTimer);
    reconnectTimer = undefined;
    opened = false;
    if (!ws) return;
    ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
    ws.close();
    ws = null;
  };

  const reportDown = () =>
    handlers.onStatusChange(attempt >= DEGRADE_AFTER_ATTEMPTS ? "degraded" : "connecting");

  const fail = () => {
    discard();
    attempt += 1;
    reportDown();
    const backoff = Math.min(INITIAL_BACKOFF_MS * 2 ** (attempt - 1), MAX_BACKOFF_MS);
    const jitter = backoff * (0.8 + Math.random() * 0.4);
    reconnectTimer = setTimeout(connect, jitter);
  };

  const touch = () => {
    lastActivityAt = Date.now();
    clearTimeout(idleTimer);
    idleTimer = setTimeout(fail, IDLE_TIMEOUT_MS);
  };

  function connect() {
    reconnectTimer = undefined;
    ws = new WebSocket(WS_URL);
    connectTimer = setTimeout(fail, CONNECT_TIMEOUT_MS);

    ws.onopen = () => {
      clearTimeout(connectTimer);
      opened = true;
      touch();
      stableTimer = setTimeout(() => {
        attempt = 0;
      }, STABLE_AFTER_MS);
      handlers.onStatusChange("live");
    };

    ws.onmessage = (event: MessageEvent) => {
      attempt = 0;
      touch();
      let parsed: unknown;
      try {
        parsed = JSON.parse(String(event.data));
      } catch {
        return; // P2PQuake 側の一時的な不正フレームは無視して接続を維持する
      }
      const message = parseP2PQuakeMessage(parsed);
      if (message) handlers.onMessage(message);
    };

    ws.onerror = fail;
    ws.onclose = fail;
  }

  connect();

  return {
    reconnectNow: ({ networkChanged = false } = {}) => {
      if (closedByCaller) return;
      const waiting = reconnectTimer !== undefined;
      const maybeDead = opened && Date.now() - lastActivityAt > RESUME_IDLE_MS;
      if (!waiting && !maybeDead && !networkChanged) return;
      discard();
      reportDown();
      connect();
    },
    close: () => {
      closedByCaller = true;
      discard();
      handlers.onStatusChange("closed");
    },
  };
};
