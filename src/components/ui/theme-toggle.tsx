"use client";

import { useEffect, useState } from "react";
import { IconSun, IconMoon } from "./icons";

type Theme = "light" | "dark";

const STORAGE_KEY = "earthradar-theme";

/** ブラウザの枠の色を globals.css の --bg に合わせる */
const syncThemeColor = (theme: Theme) => {
  document
    .querySelectorAll('meta[name="theme-color"]')
    .forEach((meta) => meta.setAttribute("content", theme === "dark" ? "#0a0c10" : "#f6f7f9"));
};

const applyTheme = (theme: Theme) => {
  document.documentElement.setAttribute("data-theme", theme);
  syncThemeColor(theme);
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // 保存できない環境では、この画面の間だけ切り替える
  }
};

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme") as Theme | null;
    const initial =
      current ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    setTheme(initial);
    syncThemeColor(initial);
  }, []);

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    applyTheme(next);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={theme === "dark" ? "ライトモードに切り替え" : "ダークモードに切り替え"}
      title={theme === "dark" ? "ライトモードに切り替え" : "ダークモードに切り替え"}
      className="inline-flex h-9 w-9 items-center justify-center rounded-md text-text-secondary
        transition-colors duration-150 hover:bg-surface-hover hover:text-text-primary cursor-pointer"
    >
      {theme === "dark" ? <IconSun /> : <IconMoon />}
    </button>
  );
}
