import type { JMAQuakeMessage } from "@/types";

interface Group {
  id: string;
  /** 震源名。まだ発表されていなければ空文字 */
  name: string;
  /** 観測点ごとの震度まで発表された報。これ以降に届く別内容の報は別の地震とみなす */
  detail: JMAQuakeMessage | null;
  /** 発表順 */
  reports: JMAQuakeMessage[];
}

const hypocenterName = (report: JMAQuakeMessage) => report.earthquake.hypocenter?.name ?? "";
const hasStationPoints = (report: JMAQuakeMessage) => report.points.some((point) => !point.isArea);

const isRevisionOf = (report: JMAQuakeMessage, detail: JMAQuakeMessage): boolean => {
  const correct = report.issue?.correct;
  if (correct && correct !== "None" && correct !== "Unknown") return true;
  const a = report.earthquake.hypocenter;
  const b = detail.earthquake.hypocenter;
  return (
    a?.latitude === b?.latitude &&
    a?.longitude === b?.longitude &&
    a?.depth === b?.depth &&
    a?.magnitude === b?.magnitude
  );
};

/** 発生時刻は分単位なので、同じ時刻でも別の地震のことがある。確かでなければまとめない */
const belongsTo = (report: JMAQuakeMessage, group: Group): boolean => {
  const name = hypocenterName(report);
  if (!name) return !group.detail;
  if (!group.name) return true;
  return group.name === name && (!group.detail || isRevisionOf(report, group.detail));
};

const summarize = ({ id, reports }: Group): JMAQuakeMessage => {
  const newestFirst = [...reports].reverse();
  const latest = newestFirst[0];
  // 震源だけの報には震度が、震度速報には震源がないので、それぞれ持っている最新の報から採る
  const located = newestFirst.find((report) => hypocenterName(report)) ?? latest;
  const scaled = newestFirst.find((report) => report.earthquake.maxScale > 0) ?? latest;
  return {
    ...latest,
    id,
    earthquake: {
      ...latest.earthquake,
      hypocenter: located.earthquake.hypocenter,
      maxScale: scaled.earthquake.maxScale,
    },
    points: scaled.points,
  };
};

/**
 * 1つの地震は「震度速報 → 震源 → 各地の震度」と複数の報に分けて発表される。
 * それらを1件にまとめ、発生の新しい順に返す。id は続報が届いても変わらない。
 */
export const groupQuakes = (messages: JMAQuakeMessage[]): JMAQuakeMessage[] => {
  const byTime = new Map<string, Group[]>();
  for (const report of [...messages].sort((a, b) => a.time.localeCompare(b.time))) {
    const { time } = report.earthquake;
    const sameTime = byTime.get(time) ?? [];
    byTime.set(time, sameTime);

    const name = hypocenterName(report);
    let group =
      sameTime.find((g) => g.name === name && belongsTo(report, g)) ??
      sameTime.find((g) => belongsTo(report, g));
    if (!group) {
      group = { id: `${time}#${sameTime.length}`, name: "", detail: null, reports: [] };
      sameTime.push(group);
    }
    group.reports.push(report);
    group.name ||= name;
    if (hasStationPoints(report)) group.detail = report;
  }
  return [...byTime.values()]
    .flat()
    .map(summarize)
    .sort(
      (a, b) =>
        b.earthquake.time.localeCompare(a.earthquake.time) || b.time.localeCompare(a.time)
    );
};
