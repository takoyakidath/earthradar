import { describe, it, expect } from "vitest";
import type { EewMessage, JMATsunamiMessage } from "@/types";
import {
  dismissEew,
  EEW_DISPLAY_MS,
  expireEews,
  initialFeedData,
  mergeHistory,
  mergeLive,
} from "./feedState";

const NOW = Date.parse("2026-12-25T12:00:00Z"); // 21:00:00 JST
const eew = (
  eventId: string,
  serial: number,
  { scale = 45, cancelled = false, time = "2026/12/25 20:59:30" } = {}
): EewMessage => ({
  id: `${eventId}-${serial}-${cancelled}`,
  time,
  code: 556,
  cancelled,
  issue: { time, eventId, serial: String(serial) },
  areas: [{ pref: "p", name: "n", scaleFrom: scale, scaleTo: scale }],
});
const tsunami = (id: string, time: string, cancelled = false): JMATsunamiMessage => ({
  id,
  time,
  code: 552,
  cancelled,
  areas: [{ grade: "Warning", immediate: false, name: "n" }],
});
const active = (state: typeof initialFeedData) =>
  state.eews.map((e) => `${e.message.issue.eventId}#${e.message.issue.serial}`);

describe("EEW", () => {
  it("cancelling one event keeps another event's warning", () => {
    let s = mergeLive(initialFeedData, eew("A", 1), NOW);
    s = mergeLive(s, eew("B", 1), NOW);
    s = mergeLive(s, eew("A", 2, { cancelled: true }), NOW);
    expect(active(s)).toEqual(["B#1"]);
  });

  it("a late history response cannot revive a cancelled event or roll back a newer serial", () => {
    let s = mergeLive(initialFeedData, eew("A", 2, { cancelled: true }), NOW);
    s = mergeLive(s, eew("B", 5), NOW);
    s = mergeHistory(s, [eew("A", 1), eew("B", 4)], NOW);
    expect(active(s)).toEqual(["B#5"]);
  });

  it("stays dismissed for follow-ups unless the predicted intensity rises", () => {
    let s = dismissEew(mergeLive(initialFeedData, eew("A", 3), NOW), "A");
    s = mergeLive(s, eew("A", 4), NOW);
    s = mergeHistory(s, [eew("A", 3)], NOW);
    expect(active(s)).toEqual([]);
    s = mergeLive(s, eew("A", 5, { scale: 60 }), NOW);
    expect(active(s)).toEqual(["A#5"]);
  });

  it("ignores past EEWs in history but keeps recent ones", () => {
    const s = mergeHistory(
      initialFeedData,
      [eew("old", 1, { time: "2026/12/18 21:55:29" }), eew("bad", 1, { time: "?" }), eew("new", 1)],
      NOW
    );
    expect(active(s)).toEqual(["new#1"]);
  });

  it("judges history age by the server clock", () => {
    // 端末が4分進んでいる: 発表30秒後でも古いとみなさない
    const fast = 4 * 60 * 1000;
    expect(active(mergeHistory(initialFeedData, [eew("A", 1)], NOW + fast, -fast))).toEqual(["A#1"]);
    // 端末が30分遅れている: 25分前の EEW を今のものとして扱わない
    const slow = 30 * 60 * 1000;
    const old = eew("A", 1, { time: "2026/12/25 20:35:00" });
    expect(active(mergeHistory(initialFeedData, [old], NOW - slow, slow))).toEqual([]);
  });

  it("always shows a live EEW even if the device clock is wrong, then expires it", () => {
    const wrongNow = NOW + 60 * 60 * 1000;
    const s = mergeLive(initialFeedData, eew("A", 1), wrongNow);
    expect(active(expireEews(s, wrongNow + 1000))).toEqual(["A#1"]);
    expect(active(expireEews(s, wrongNow + EEW_DISPLAY_MS))).toEqual([]);
  });
});

describe("tsunami", () => {
  it("does not let older information overwrite a newer cancellation", () => {
    let s = mergeLive(initialFeedData, tsunami("2", "2026/12/25 20:50:00", true), NOW);
    s = mergeHistory(s, [tsunami("1", "2026/12/25 20:00:00")], NOW);
    expect(s.latestTsunami?.cancelled).toBe(true);
  });

  it("restores a warning issued hours ago, but not one from days ago", () => {
    const recent = mergeHistory(initialFeedData, [tsunami("1", "2026/12/25 10:00:00")], NOW);
    expect(recent.latestTsunami?.id).toBe("1");
    const old = mergeHistory(initialFeedData, [tsunami("1", "2026/12/18 10:00:00")], NOW);
    expect(old.latestTsunami).toBeNull();
  });
});

it("returns the same reference when nothing changed", () => {
  const s = mergeLive(initialFeedData, eew("A", 1), NOW);
  expect(mergeHistory(s, [eew("A", 1)], NOW)).toBe(s);
});
