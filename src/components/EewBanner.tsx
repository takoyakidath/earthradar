import type { EewMessage } from "@/types";
import { convertMaxScaleToText, getEewMaxScale, parseJst } from "@/utils";
import { IconAlertTriangle, IconClose } from "./ui/icons";

const formatIntensity = (eew: EewMessage): string => {
  const { scale, orMore } = getEewMaxScale(eew);
  const text = convertMaxScaleToText(scale);
  if (!text) return "不明";
  return orMore ? `${text}程度以上` : text;
};

const formatTime = (time: string | undefined): string => {
  const epoch = time ? parseJst(time) : NaN;
  return Number.isNaN(epoch)
    ? "不明"
    : new Date(epoch).toLocaleTimeString("ja-JP", { timeZone: "Asia/Tokyo" });
};

export default function EewBanner({
  eew,
  onDismiss,
}: {
  eew: EewMessage;
  onDismiss: (eventId: string) => void;
}) {
  const hypocenter = eew.earthquake?.hypocenter;
  // P2PQuake は不明な値を空文字や -1 で返す
  const magnitude = hypocenter && hypocenter.magnitude >= 0 ? hypocenter.magnitude : "―";

  return (
    <div
      role="alert"
      className="animate-slide-down border-b border-black/10 bg-alert px-4 py-3 text-white shadow-glow-danger"
    >
      <div className="mx-auto flex max-w-4xl items-start gap-3">
        <IconAlertTriangle className="mt-0.5 h-6 w-6 shrink-0 animate-pulse-soft" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-base font-bold tracking-tight">
            緊急地震速報
            <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide">
              速報値・未確定
            </span>
          </div>
          <div className="mt-0.5 text-sm tabular-nums">
            {hypocenter?.name || "震源調査中"} ・ M{magnitude} ・ 想定最大{formatIntensity(eew)}
          </div>
          <div className="mt-1 text-xs tabular-nums text-white/90">
            発生: {formatTime(eew.earthquake?.originTime)} ／
            この情報は気象庁の緊急地震速報の代替ではありません(P2P地震情報提供・品質無保証)
          </div>
        </div>
        <button
          type="button"
          onClick={() => onDismiss(eew.issue.eventId)}
          aria-label="緊急地震速報を閉じる"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white/80
            transition-colors duration-150 hover:bg-white/15 hover:text-white cursor-pointer"
        >
          <IconClose className="h-4.5 w-4.5" />
        </button>
      </div>
    </div>
  );
}
