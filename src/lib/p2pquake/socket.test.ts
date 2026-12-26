import { describe, it, expect, vi, beforeEach } from "vitest";
import { createP2PQuakeSocket } from "./socket";

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
  }

  close() {
    this.onclose?.();
  }

  emitOpen() {
    this.onopen?.();
  }

  emitMessage(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }

  emitClose() {
    this.onclose?.();
  }
}

describe("createP2PQuakeSocket", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.useFakeTimers();
  });

  it("reports 'live' once connected and forwards parsed messages", () => {
    const onMessage = vi.fn();
    const onStatusChange = vi.fn();
    createP2PQuakeSocket({ onMessage, onStatusChange });

    const socket = FakeWebSocket.instances[0];
    socket.emitOpen();
    expect(onStatusChange).toHaveBeenCalledWith("live");

    socket.emitMessage({ id: "1", time: "t", code: 551, earthquake: { time: "t", maxScale: 10 }, points: [] });
    expect(onMessage).toHaveBeenCalledWith(expect.objectContaining({ code: 551 }));
  });

  it("ignores unparseable frames instead of throwing", () => {
    const onMessage = vi.fn();
    createP2PQuakeSocket({ onMessage, onStatusChange: vi.fn() });
    const socket = FakeWebSocket.instances[0];
    // emitMessage() JSON.stringify's its input, so a genuinely malformed frame must be
    // delivered by calling onmessage directly with a non-JSON string payload.
    expect(() => socket.onmessage?.({ data: "not json { at all" })).not.toThrow();
    expect(onMessage).not.toHaveBeenCalled();
  });

  it("reconnects with backoff after a close, and degrades after repeated failures", () => {
    const onStatusChange = vi.fn();
    createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange });

    for (let i = 0; i < 6; i++) {
      const socket = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
      socket.emitClose();
      vi.runOnlyPendingTimers();
    }

    expect(onStatusChange).toHaveBeenCalledWith("degraded");
  });

  it("stops reconnecting once the caller calls close()", () => {
    const onStatusChange = vi.fn();
    const controller = createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange });
    controller.close();
    expect(onStatusChange).toHaveBeenLastCalledWith("closed");

    const countBefore = FakeWebSocket.instances.length;
    vi.runAllTimers();
    expect(FakeWebSocket.instances.length).toBe(countBefore);
  });
});

describe("reconnectNow", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.useFakeTimers();
  });

  it("skips the pending backoff without opening a second socket", () => {
    const socket = createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange: vi.fn() });
    socket.reconnectNow(); // 接続試行中は何もしない
    expect(FakeWebSocket.instances.length).toBe(1);

    FakeWebSocket.instances[0].emitClose();
    socket.reconnectNow();
    expect(FakeWebSocket.instances.length).toBe(2);
    vi.advanceTimersByTime(5000); // 元の再接続タイマーが残っていれば3本目ができる
    expect(FakeWebSocket.instances.length).toBe(2);
  });

  it("replaces a long-silent open connection on resume, but keeps an active one", () => {
    const socket = createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange: vi.fn() });
    FakeWebSocket.instances[0].emitOpen();
    socket.reconnectNow();
    expect(FakeWebSocket.instances.length).toBe(1);
    vi.advanceTimersByTime(60_000);
    socket.reconnectNow();
    expect(FakeWebSocket.instances.length).toBe(2);
  });

  it("always replaces the connection when the network changed", () => {
    const socket = createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange: vi.fn() });
    FakeWebSocket.instances[0].emitOpen();
    socket.reconnectNow({ networkChanged: true });
    expect(FakeWebSocket.instances.length).toBe(2);
  });
});

describe("unhealthy connections", () => {
  beforeEach(() => {
    FakeWebSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeWebSocket as unknown as typeof WebSocket);
    vi.useFakeTimers();
  });

  it("falls back to polling within 30s when connection attempts hang", () => {
    const onStatusChange = vi.fn();
    createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange });
    vi.advanceTimersByTime(30_000);
    expect(onStatusChange).toHaveBeenLastCalledWith("degraded");
  });

  it("does not fall back for a single drop", () => {
    const onStatusChange = vi.fn();
    createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange });
    FakeWebSocket.instances[0].emitOpen();
    vi.advanceTimersByTime(60_000);
    FakeWebSocket.instances[0].emitClose();
    vi.advanceTimersByTime(1500);
    FakeWebSocket.instances[1].emitOpen();
    expect(onStatusChange.mock.calls.flat()).toEqual(["live", "connecting", "live"]);
  });

  it("backs off when the server accepts and immediately closes", () => {
    const onStatusChange = vi.fn();
    createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange });
    let handled = 0;
    for (let t = 0; t < 60_000; t += 100) {
      for (; handled < FakeWebSocket.instances.length; handled++) {
        FakeWebSocket.instances[handled].emitOpen();
        FakeWebSocket.instances[handled].emitClose();
      }
      vi.advanceTimersByTime(100);
    }
    expect(FakeWebSocket.instances.length).toBeLessThan(9);
    expect(onStatusChange).toHaveBeenCalledWith("degraded");
  });

  it("reconnects when an open connection goes silent", () => {
    createP2PQuakeSocket({ onMessage: vi.fn(), onStatusChange: vi.fn() });
    FakeWebSocket.instances[0].emitOpen();
    vi.advanceTimersByTime(4 * 60_000);
    FakeWebSocket.instances[0].emitMessage({ code: 555 });
    vi.advanceTimersByTime(4 * 60_000);
    expect(FakeWebSocket.instances.length).toBe(1);
    vi.advanceTimersByTime(2 * 60_000 + 3000);
    expect(FakeWebSocket.instances.length).toBe(2);
  });
});
