// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import EewBanner from "./EewBanner";
import type { EewMessage } from "@/types";

const baseEew: EewMessage = {
  id: "1",
  time: "2026/01/01 00:00:00",
  code: 556,
  cancelled: false,
  earthquake: {
    originTime: "2026/01/01 00:00:00",
    arrivalTime: "2026/01/01 00:00:10",
    hypocenter: {
      name: "宗谷地方北部",
      latitude: 44.9,
      longitude: 142.1,
      depth: 10,
      magnitude: 5.5,
    },
  },
  issue: { time: "2026/01/01 00:00:24", eventId: "e1", serial: "1" },
  areas: [{ pref: "北海道道北", name: "上川地方北部", scaleFrom: 45, scaleTo: 45 }],
};

afterEach(cleanup);

describe("EewBanner", () => {
  it("renders hypocenter, predicted intensity, and an explicit unofficial-source disclaimer", () => {
    render(<EewBanner eew={baseEew} onDismiss={vi.fn()} />);
    expect(screen.getByText(/宗谷地方北部/)).toBeInTheDocument();
    expect(screen.getByText(/震度5弱/)).toBeInTheDocument();
    expect(screen.getByText(/代替ではありません/)).toBeInTheDocument();
  });

  it.each([
    [70, "想定最大震度7程度以上"],
    [45, "想定最大震度5弱程度以上"],
  ])("treats scaleTo=99 as 'scaleFrom or more' (scaleFrom=%i)", (scaleFrom, expected) => {
    const eew: EewMessage = {
      ...baseEew,
      areas: [{ pref: "北海道道北", name: "上川地方北部", scaleFrom, scaleTo: 99 }],
    };
    render(<EewBanner eew={eew} onDismiss={vi.fn()} />);
    expect(screen.getByText(new RegExp(expected))).toBeInTheDocument();
  });

  it("stays visible and closable when the earthquake details are missing", () => {
    const onDismiss = vi.fn();
    render(<EewBanner eew={{ ...baseEew, earthquake: undefined }} onDismiss={onDismiss} />);
    expect(screen.getByText(/震源調査中/)).toBeInTheDocument();
    screen.getByRole("button", { name: "緊急地震速報を閉じる" }).click();
    expect(onDismiss).toHaveBeenCalledWith("e1");
  });
});
