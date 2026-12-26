import { describe, it, expect } from "vitest";
import type { JMAQuakeMessage } from "@/types";
import { groupQuakes } from "./quakeGroups";

const T = "2026/12/25 21:49:00";
const report = (
  id: string,
  issued: string,
  { name = "", scale = -1, magnitude = 3.9, area = false, correct = "None", time = T } = {}
): JMAQuakeMessage => ({
  id,
  code: 551,
  time: `2026/12/25 ${issued}`,
  issue: { time: issued, type: "", correct },
  earthquake: {
    time,
    maxScale: scale,
    hypocenter: name
      ? { name, latitude: 32.3, longitude: 130.8, depth: 10, magnitude }
      : { name: "", latitude: -200, longitude: -200, depth: -1, magnitude: -1 },
  },
  points: scale > 0 ? [{ pref: "熊本県", addr: id, isArea: area, scale }] : [],
});
const prompt = report("prompt", "21:50:36", { scale: 30, area: true });
const destination = report("destination", "21:51:33", { name: "球磨" });
const detail = report("detail", "21:52:46", { name: "球磨", scale: 40 });

describe("groupQuakes", () => {
  it("merges the reports of one quake, keeping its id stable as they arrive", () => {
    const first = groupQuakes([prompt]);
    const second = groupQuakes([destination, prompt]);
    const third = groupQuakes([detail, destination, prompt]);
    expect([first.length, second.length, third.length]).toEqual([1, 1, 1]);
    expect(new Set([first[0].id, second[0].id, third[0].id]).size).toBe(1);

    // 震源だけの報が届いても、震度速報の震度を失わない
    expect(second[0].earthquake.hypocenter?.name).toBe("球磨");
    expect(second[0].earthquake.maxScale).toBe(30);
    expect(second[0].points).toEqual(prompt.points);
    expect(third[0].earthquake.maxScale).toBe(40);
  });

  it("keeps different quakes in the same minute apart", () => {
    const other = report("other", "21:53:00", { name: "宮城県沖", scale: 10 });
    const sameName = report("same", "21:53:10", { name: "球磨", scale: 10, magnitude: 2.1 });
    const latePrompt = report("late", "21:53:20", { scale: 50, area: true });
    expect(groupQuakes([detail, other, sameName, latePrompt])).toHaveLength(4);
  });

  it("replaces a detailed report with its revision or correction", () => {
    const revision = report("rev", "21:55:00", { name: "球磨", scale: 45 });
    const correction = report("cor", "21:56:00", {
      name: "球磨", scale: 50, magnitude: 4.2, correct: "ScaleAndDestination",
    });
    const result = groupQuakes([detail, revision, correction]);
    expect(result).toHaveLength(1);
    expect(result[0].earthquake.maxScale).toBe(50);
  });

  it("sorts by the time the quake occurred", () => {
    const older = report("older", "21:59:00", { name: "茨城県沖", scale: 10, time: "2026/12/25 21:00:00" });
    expect(groupQuakes([older, detail]).map((q) => q.points[0].addr)).toEqual(["detail", "older"]);
  });
});
