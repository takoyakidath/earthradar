// @vitest-environment node
import { describe, it, expect, vi, afterEach } from "vitest";
import { GET } from "./route";

describe("GET /api/earthquakes", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("returns parsed P2PQuake messages with a short cache header on success", async () => {
    const fetchMock = vi.fn(async (url: string) => ({
      ok: true,
      json: async () =>
        url.includes("codes=552")
          ? [{ id: "t1", time: "t", code: 552, cancelled: false, areas: [] }]
          : [
              { id: "1", time: "t", code: 551, earthquake: { time: "t", maxScale: 10 }, points: [] },
              { id: "2", time: "t", code: 999 }, // 未知コードは除外される
            ],
    }));
    global.fetch = fetchMock as unknown as typeof fetch;

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toContain("max-age");
    expect(res.headers.get("X-Partial")).toBeNull();
    // 津波情報は余震の情報に押し出されないよう、別のリクエストで取得する
    expect(body.map((m: { code: number }) => m.code)).toEqual([551, 552]);
  });

  it("returns what it has, marked partial, when only one request fails, without retrying a 429", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.includes("codes=552")
        ? { ok: false, status: 429 }
        : {
            ok: true,
            json: async () => [
              { id: "1", time: "t", code: 551, earthquake: { time: "t", maxScale: 10 } },
            ],
          }
    );
    global.fetch = fetchMock as unknown as typeof fetch;

    const res = await GET();
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Partial")).toBe("1");
    expect(await res.json()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("returns 502 with a Japanese error message when upstream fails repeatedly", async () => {
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500 }) as unknown as typeof fetch;

    const res = await GET();
    const body = await res.json();

    expect(res.status).toBe(502);
    expect(body.error).toBeTruthy();
  }, 10000);
});
