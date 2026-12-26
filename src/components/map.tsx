"use client";
import dynamic from "next/dynamic";
import MapErrorBoundary from "./MapErrorBoundary";
import { IconRadar } from "./ui/icons";

const MapData = dynamic(() => import("./mapdata"), {
  loading: () => (
    <div className="flex h-full w-full items-center justify-center bg-surface-sunken">
      <div className="flex flex-col items-center gap-3 text-text-tertiary">
        <IconRadar className="h-8 w-8 animate-radar-sweep text-brand" />
        <p className="text-sm">地図を読み込んでいます…</p>
      </div>
    </div>
  ),
  ssr: false,
});

export default function Map() {
  return (
    <MapErrorBoundary>
      <MapData />
    </MapErrorBoundary>
  );
}
