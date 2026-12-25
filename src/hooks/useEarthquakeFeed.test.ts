import { describe, it, expect } from "vitest";
import type { EewMessage } from "@/types";
import { isStaleEew } from "./useEarthquakeFeed";

const eew = (time: string): EewMessage => ({
  id: "1",
  time,
  code: 556,
  cancelled: false,
  issue: { time, eventId: "e", serial: "1" },
  areas: [],
});
const now = Date.parse("2026-12-25T12:00:00Z"); // 21:00 JST

describe("isStaleEew", () => {
  it("keeps an EEW issued within the last 3 minutes (JST)", () => {
    expect(isStaleEew(eew("2026/12/25 20:58:00"), now)).toBe(false);
  });
  it("rejects past EEWs and unparseable times", () => {
    expect(isStaleEew(eew("2026/12/18 21:55:29"), now)).toBe(true);
    expect(isStaleEew(eew("?"), now)).toBe(true);
  });
});
