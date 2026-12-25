"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { MapContainer, GeoJSON, Marker, Popup, useMap } from "react-leaflet";
import L, { type StyleFunction } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";

import type { JMAStation } from "@/types";
import { hasValidHypocenter } from "@/lib/p2pquake/guards";
import { normalize, convertMaxScaleToText } from "@/utils";
import { useEarthquakeFeedContext } from "@/contexts/EarthquakeFeedProvider";
import { shindoColorMap, shindoIconMap, DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "@/constants";
import { MapLegend } from "./MapLegend";

// new URL(..., import.meta.url) でハッシュ付き URL になり、長期キャッシュできる
const ZONE_URL = new URL("../assets/zone.geojson", import.meta.url).toString();
const STATIONS_URL = new URL("../assets/stations.json", import.meta.url).toString();

const FlyToEpicenter = ({ lat, lon }: { lat: number; lon: number }) => {
  const map = useMap();
  useEffect(() => {
    map.flyTo([lat, lon], 7, { duration: 1.5 });
  }, [lat, lon, map]);
  return null;
};

const DEFAULT_ICON_OPTIONS = {
  iconSize: [24, 24] as [number, number],
  iconAnchor: [12, 12] as [number, number],
  popupAnchor: [0, -20] as [number, number],
};

export default function MapData() {
  const [geoData, setGeoData] = useState<FeatureCollection<Geometry, GeoJsonProperties> | null>(null);
  const [stations, setStations] = useState<JMAStation[]>([]);
  const { quakes, selectedId } = useEarthquakeFeedContext();

  useEffect(() => {
    const controller = new AbortController();
    const loadData = async () => {
      try {
        const [geoJson, stationJson] = await Promise.all([
          fetch(ZONE_URL, { signal: controller.signal }).then((res) => res.json()),
          fetch(STATIONS_URL, { signal: controller.signal }).then((res) => res.json()),
        ]);
        setGeoData(geoJson as FeatureCollection<Geometry, GeoJsonProperties>);
        setStations(
          (stationJson as [string, number, number, string][]).map(([name, lat, lon, areaCode]) => ({
            name,
            lat,
            lon,
            areaCode,
          }))
        );
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return;
        console.error("[MapData] failed to load static map data", error);
      }
    };
    loadData();
    return () => controller.abort();
  }, []);

  const shindoIcons = useMemo(() => {
    const icons = new Map<number, L.Icon>();
    for (const [scaleKey, fileSuffix] of Object.entries(shindoIconMap)) {
      icons.set(
        Number(scaleKey),
        L.icon({ iconUrl: `/intensity/jqk_${fileSuffix}.png`, ...DEFAULT_ICON_OPTIONS })
      );
    }
    return icons;
  }, []);

  const defaultShindoIcon = useMemo(
    () => L.icon({ iconUrl: "/intensity/jqk_int_.png", ...DEFAULT_ICON_OPTIONS }),
    []
  );

  const epicenterIcon = useMemo(
    () =>
      L.icon({
        iconUrl: "/epicenter.png",
        iconSize: [40, 40],
        iconAnchor: [20, 20],
        popupAnchor: [0, -30],
      }),
    []
  );

  const stationByNormalizedName = useMemo(() => {
    const map = new Map<string, JMAStation>();
    for (const station of stations) map.set(normalize(station.name), station);
    return map;
  }, [stations]);

  const latestQuake = useMemo(
    () => quakes.find((quake) => hasValidHypocenter(quake.earthquake.hypocenter)),
    [quakes]
  );

  const selectedQuake = useMemo(
    () =>
      selectedId
        ? quakes.find(
            (quake) => quake.id === selectedId && hasValidHypocenter(quake.earthquake.hypocenter)
          )
        : undefined,
    [quakes, selectedId]
  );

  // サイドバーでカードを選択している間はその地震を表示、それ以外は最新の地震を表示する
  const activeQuake = selectedQuake ?? latestQuake;

  const filledMap = useMemo(() => {
    const result: Record<string, number> = {};
    if (!activeQuake) return result;
    for (const point of activeQuake.points) {
      if (point.isArea) continue;
      const station = stationByNormalizedName.get(normalize(point.addr));
      if (!station) continue;
      const { areaCode } = station;
      if (!result[areaCode] || result[areaCode] < point.scale) {
        result[areaCode] = point.scale;
      }
    }
    return result;
  }, [activeQuake, stationByNormalizedName]);

  // 参照を固定し、震度が変わったときだけ全ポリゴンのスタイルを再計算させる
  const polygonStyle = useCallback<StyleFunction<GeoJsonProperties>>((feature) => {
    const scale = filledMap[feature?.properties?.code];

    return {
      color: "#fff",
      weight: 1.5,
      opacity: 1,
      fillColor: scale ? shindoColorMap[scale] : "#3a3a3a",
      fillOpacity: 1,
    };
  }, [filledMap]);

  // 大きな地震では観測点が数千になるため、接続状態の変化などでは作り直さない
  const stationMarkers = useMemo(
    () =>
      activeQuake?.points.map((point, i) => {
        if (point.isArea) return null;
        const station = stationByNormalizedName.get(normalize(point.addr));
        if (!station) return null;
        return (
          <Marker
            key={`pt-${i}`}
            position={[station.lat, station.lon]}
            icon={shindoIcons.get(point.scale) ?? defaultShindoIcon}
          >
            <Popup>
              <div className="text-xs">
                <p className="font-semibold">{station.name}</p>
                <p>{convertMaxScaleToText(point.scale) ?? "震度不明"}</p>
              </div>
            </Popup>
          </Marker>
        );
      }),
    [activeQuake, stationByNormalizedName, shindoIcons, defaultShindoIcon]
  );

  return (
    <div className="relative h-full w-full bg-[#0c0f14]">
      <MapContainer
        center={DEFAULT_MAP_CENTER}
        zoom={DEFAULT_MAP_ZOOM}
        scrollWheelZoom
        preferCanvas
        style={{ height: "100%", width: "100%" }}
      >
        {geoData && <GeoJSON data={geoData} style={polygonStyle} />}
        {activeQuake?.earthquake.hypocenter && (
          <>
            <FlyToEpicenter
              lat={activeQuake.earthquake.hypocenter.latitude}
              lon={activeQuake.earthquake.hypocenter.longitude}
            />
            <Marker
              position={[
                activeQuake.earthquake.hypocenter.latitude,
                activeQuake.earthquake.hypocenter.longitude,
              ]}
              icon={epicenterIcon}
            >
              <Popup>
                <div className="text-xs">
                  <p className="font-semibold">{activeQuake.earthquake.hypocenter.name ?? "震源不明"}</p>
                  <p className="tabular-nums">
                    M{activeQuake.earthquake.hypocenter.magnitude} ／ 深さ{" "}
                    {activeQuake.earthquake.hypocenter.depth}km
                  </p>
                  {convertMaxScaleToText(activeQuake.earthquake.maxScale) && (
                    <p>最大 {convertMaxScaleToText(activeQuake.earthquake.maxScale)}</p>
                  )}
                </div>
              </Popup>
            </Marker>
            {stationMarkers}
          </>
        )}
      </MapContainer>

      <MapLegend />
    </div>
  );
}
