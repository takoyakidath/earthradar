"use client";

import EewBanner from "./EewBanner";
import TsunamiBanner from "./TsunamiBanner";
import type { EewMessage, JMATsunamiMessage } from "@/types";

export default function AlertBanners({
  eews,
  tsunami,
  onDismissEew,
}: {
  eews: EewMessage[];
  tsunami: JMATsunamiMessage | null;
  onDismissEew: (eventId: string) => void;
}) {
  if (eews.length === 0 && !tsunami) return null;
  return (
    <div
      className="fixed inset-x-0 top-0 z-(--z-alert) flex max-h-[50dvh] flex-col overflow-y-auto overscroll-contain pt-[env(safe-area-inset-top)] *:shrink-0"
      aria-live="assertive"
      aria-atomic="false"
    >
      {eews.map((eew) => (
        <EewBanner key={eew.issue.eventId} eew={eew} onDismiss={onDismissEew} />
      ))}
      <TsunamiBanner tsunami={tsunami} />
    </div>
  );
}
