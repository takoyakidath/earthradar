"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { MapContainer, GeoJSON, Marker, Popup, useMap } from "react-leaflet";
import L, { type StyleFunction } from "leaflet";
import "leaflet/dist/leaflet.css";
import type { FeatureCollection, Geometry, GeoJsonProperties } from "geojson";

import type { JMAStation } from "@/types";
import { hasValidHypocenter } from "@/lib/p2pquake/guards";
import { getAreaScales } from "@/lib/areaScales";
import { normalize, convertMaxScaleToText, formatDepth, formatMagnitude } from "@/utils";
import { useEarthquakeFeedContext } from "@/contexts/EarthquakeFeedProvider";
import { shindoColorMap, shindoIconMap, DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM } from "@/constants";
import { MapLegend } from "./MapLegend";
import { Button } from "./ui/button";

// new URL(..., import.meta.url) でハッシュ付き URL になり、長期キャッシュできる
const ZONE_URL = new URL("../assets/zone.geojson", import.meta.url).toString();
const STATIONS_URL = new URL("../assets/stations.json", import.meta.url).toString();

const RETRY_MIN_MS = 3000;
const RETRY_MAX_MS = 30000;
const EPICENTER_ZOOM = 7;
const NO_DATA_COLOR = "#3a3a3a";
/** 地図データは国内だけなので、この外の震源へ移動すると何も描かれない */
const MAP_COVERAGE = L.latLngBounds([20, 121], [47, 152]);

const fetchJson = async (url: string, signal: AbortSignal): Promise<unknown> => {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
};

/** 震源があれば震源へ、なければ揺れた区域全体が入る範囲へ移動する */
const MapView = ({
  quakeId,
  lat,
  lon,
  bounds,
}: {
  quakeId?: string;
  lat?: number;
  lon?: number;
  bounds: L.LatLngBounds | null;
}) => {
  const map = useMap();
  useEffect(() => {
    if (!quakeId) return;
    const options = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? { animate: false }
      : { duration: 1.5 };
    if (lat !== undefined && lon !== undefined) map.flyTo([lat, lon], EPICENTER_ZOOM, options);
    else if (bounds) map.flyToBounds(bounds, { ...options, maxZoom: EPICENTER_ZOOM });
    else map.flyTo(DEFAULT_MAP_CENTER, DEFAULT_MAP_ZOOM, options);
  }, [quakeId, lat, lon, bounds, map]);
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
  const [loadFailed, setLoadFailed] = useState(false);
  const { quakes, selectedId, selectQuake } = useEarthquakeFeedContext();

  useEffect(() => {
    const controller = new AbortController();
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    const loadData = async (retryDelay: number) => {
      try {
        const [geoJson, stationJson] = await Promise.all([
          fetchJson(ZONE_URL, controller.signal),
          fetchJson(STATIONS_URL, controller.signal),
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
        setLoadFailed(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("[MapData] failed to load static map data", error);
        setLoadFailed(true);
        retryTimer = setTimeout(
          () => loadData(Math.min(retryDelay * 2, RETRY_MAX_MS)),
          retryDelay
        );
      }
    };
    loadData(RETRY_MIN_MS);
    return () => {
      clearTimeout(retryTimer);
      controller.abort();
    };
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

  const areaCodeByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const feature of geoData?.features ?? []) {
      if (feature.properties) map.set(normalize(feature.properties.name), feature.properties.code);
    }
    return map;
  }, [geoData]);

  // サイドバーでカードを選択している間はその地震を表示、それ以外は最新の地震を表示する
  const latestQuake = quakes[0];
  const activeQuake = quakes.find((quake) => quake.id === selectedId) ?? latestQuake;

  const hypocenter = activeQuake?.earthquake.hypocenter;
  const epicenter = hasValidHypocenter(hypocenter) ? hypocenter : undefined;
  const isOverseas =
    epicenter !== undefined && !MAP_COVERAGE.contains([epicenter.latitude, epicenter.longitude]);
  const flyTarget = isOverseas ? undefined : epicenter;

  const filledMap = useMemo(
    () => getAreaScales(activeQuake?.points ?? [], stations, stationByNormalizedName, areaCodeByName),
    [activeQuake, stations, stationByNormalizedName, areaCodeByName]
  );

  // 震源が未発表(震度速報)のときに表示する範囲
  const shakenBounds = useMemo(() => {
    if (epicenter || !geoData) return null;
    const features = geoData.features.filter((feature) => filledMap[feature.properties?.code]);
    return features.length > 0
      ? L.geoJSON({ type: "FeatureCollection", features } as FeatureCollection).getBounds()
      : null;
  }, [epicenter, geoData, filledMap]);

  // 参照を固定し、震度が変わったときだけ全ポリゴンのスタイルを再計算させる
  const polygonStyle = useCallback<StyleFunction<GeoJsonProperties>>((feature) => {
    const scale = filledMap[feature?.properties?.code];

    return {
      color: "#fff",
      weight: 1.5,
      opacity: 1,
      fillColor: shindoColorMap[scale] ?? NO_DATA_COLOR,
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

  let notice: string | null = null;
  if (loadFailed) notice = "地図データを取得できません。再試行しています…";
  else if (isOverseas) notice = `震源は地図の範囲外です(${epicenter?.name || "海外"})`;
  else if (activeQuake && !epicenter) notice = "震源を調査中です";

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
        <MapView
          quakeId={activeQuake?.id}
          lat={flyTarget?.latitude}
          lon={flyTarget?.longitude}
          bounds={shakenBounds}
        />
        {activeQuake && epicenter && (
          <Marker position={[epicenter.latitude, epicenter.longitude]} icon={epicenterIcon}>
            <Popup>
              <div className="text-xs">
                <p className="font-semibold">{epicenter.name || "震源不明"}</p>
                <p className="tabular-nums">
                  規模 {formatMagnitude(epicenter.magnitude)} ／ 深さ {formatDepth(epicenter.depth)}
                </p>
                {convertMaxScaleToText(activeQuake.earthquake.maxScale) && (
                  <p>最大 {convertMaxScaleToText(activeQuake.earthquake.maxScale)}</p>
                )}
              </div>
            </Popup>
          </Marker>
        )}
        {stationMarkers}
      </MapContainer>

      <div className="pointer-events-none absolute top-3 right-3 left-14 z-(--z-map-control) flex flex-col items-end gap-2">
        {activeQuake && activeQuake !== latestQuake && (
          <Button size="sm" className="pointer-events-auto shadow-card" onClick={() => selectQuake(null)}>
            最新の地震を表示
          </Button>
        )}
        {notice && (
          <p
            role="status"
            className="rounded-md bg-black/70 px-3 py-1.5 text-xs text-white backdrop-blur-sm"
          >
            {notice}
          </p>
        )}
      </div>

      <MapLegend />
    </div>
  );
}
