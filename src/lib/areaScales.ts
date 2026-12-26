import type { JMAStation, QuakePoint } from "@/types";
import { normalize } from "@/utils";

/**
 * 一覧にない観測点(新設・移設)の区域コードを、同じ市区町村の観測点から推定する。
 * 候補の区域が1つに絞れなければ undefined。
 */
export const guessAreaCode = (name: string, stations: JMAStation[]): string | undefined => {
  let longest = 0;
  let codes = new Set<string>();
  for (const station of stations) {
    const other = normalize(station.name);
    let length = 0;
    while (length < name.length && name[length] === other[length]) length++;
    if (length < longest || !/[市区町村]/.test(name.slice(1, length))) continue;
    if (length > longest) {
      longest = length;
      codes = new Set();
    }
    codes.add(station.areaCode);
  }
  return codes.size === 1 ? [...codes][0] : undefined;
};

/** 各地の震度を、区域コードごとの最大震度にまとめる */
export const getAreaScales = (
  points: QuakePoint[],
  stations: JMAStation[],
  stationByName: Map<string, JMAStation>,
  areaCodeByName: Map<string, string>
): Record<string, number> => {
  const result: Record<string, number> = {};
  if (stations.length === 0) return result;
  for (const point of points) {
    const name = normalize(point.addr);
    const code = point.isArea
      ? areaCodeByName.get(name)
      : (stationByName.get(name)?.areaCode ?? guessAreaCode(name, stations));
    if (code && point.scale > (result[code] ?? 0)) result[code] = point.scale;
  }
  return result;
};
