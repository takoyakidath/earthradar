"use client";

import { useState } from "react";
import type { JMATsunamiMessage, TsunamiArea } from "@/types";
import { IconWaves } from "./ui/icons";

/** 重い順 */
const GRADES: { grade: TsunamiArea["grade"]; label: string; background: string }[] = [
  { grade: "MajorWarning", label: "大津波警報", background: "bg-alert-strong" },
  { grade: "Warning", label: "津波警報", background: "bg-alert-strong" },
  { grade: "Watch", label: "津波注意報", background: "bg-alert-watch" },
  { grade: "Unknown", label: "津波予報", background: "bg-alert-watch" },
];

export default function TsunamiBanner({ tsunami }: { tsunami: JMATsunamiMessage | null }) {
  // 更新された津波情報は、前のものを折りたたんでいても開いて見せる
  const [collapsedId, setCollapsedId] = useState<string | null>(null);
  if (!tsunami || tsunami.cancelled || tsunami.areas.length === 0) return null;

  const known = new Set<string>(GRADES.map(({ grade }) => grade));
  const groups = GRADES.map((meta) => ({
    ...meta,
    names: tsunami.areas
      .filter((area) => (known.has(area.grade) ? area.grade : "Unknown") === meta.grade)
      .map((area) => area.name),
  })).filter((group) => group.names.length > 0);
  const collapsed = collapsedId === tsunami.id;

  return (
    <div
      role="alert"
      className={`animate-slide-down border-b border-black/10 px-4 py-3 text-white ${groups[0].background}`}
    >
      <div className="mx-auto flex max-w-4xl items-start gap-3">
        <IconWaves className="mt-0.5 h-5 w-5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-base font-bold tracking-tight">
            {groups.map((group) => `${group.label} ${group.names.length}区域`).join(" ・ ")}
          </div>
          {!collapsed && (
            <dl className="mt-0.5 space-y-0.5 text-sm">
              {groups.map((group) => (
                <div key={group.grade}>
                  <dt className="inline font-semibold">{group.label}: </dt>
                  <dd className="inline">{group.names.join("、")}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        <button
          type="button"
          onClick={() => setCollapsedId(collapsed ? null : tsunami.id)}
          aria-expanded={!collapsed}
          className="shrink-0 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors
            duration-150 hover:bg-white/15 cursor-pointer"
        >
          {collapsed ? "詳細" : "たたむ"}
        </button>
      </div>
    </div>
  );
}
