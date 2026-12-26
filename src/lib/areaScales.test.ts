import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
import { getAreaScales, guessAreaCode } from "./areaScales";
import rows from "../assets/stations.json";

const stations = (rows as [string, number, number, string][]).map(([name, lat, lon, areaCode]) => ({
  name, lat, lon, areaCode,
}));
const byName = new Map(stations.map((station) => [station.name, station]));
const areas = new Map<string, string>(
  JSON.parse(readFileSync("src/assets/zone.geojson", "utf8")).features.map((f: { properties: { name: string; code: string } }) => [
    f.properties.name,
    f.properties.code,
  ])
);

it("fills areas from 震度速報, known stations and stations missing from the list", () => {
  const point = (addr: string, isArea: boolean, scale: number) => ({ pref: "", addr, isArea, scale });
  expect(
    getAreaScales(
      [point("熊本県球磨", true, 30), point("石狩市花川", false, 10), point("三鷹市新川", false, 20)],
      stations, byName, areas
    )
  ).toEqual({ [areas.get("熊本県球磨")!]: 30, "100": 10, [areas.get("東京都多摩東部")!]: 20 });
});

it("does not guess when nothing in the same municipality is known", () => {
  expect(guessAreaCode("架空市本町", stations)).toBeUndefined();
});
