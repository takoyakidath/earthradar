"use client";

import { Component, type ReactNode } from "react";
import { Button } from "./ui/button";

/** 地図の読み込みや描画に失敗しても、地震情報の一覧と警報は表示し続ける */
export default class MapErrorBoundary extends Component<
  { children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.error("[Map] failed to render", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex h-full w-full flex-col items-center justify-center gap-3 bg-surface-sunken px-4 text-center"
      >
        <p className="text-sm text-text-secondary">
          地図を表示できません。地震情報と警報は引き続き受信しています。
        </p>
        <Button size="sm" onClick={() => window.location.reload()}>
          再読み込み
        </Button>
      </div>
    );
  }
}
