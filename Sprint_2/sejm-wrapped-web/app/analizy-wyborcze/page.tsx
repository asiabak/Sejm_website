"use client";

import dynamic from "next/dynamic";
import MapErrorBoundary from "@/components/MapErrorBoundary";

const DemographicMapView = dynamic(
  () => import("@/components/DemographicMapView"),
  {
    ssr: false,
    loading: () => (
      <div className="mx-auto flex h-[600px] w-full max-w-[1320px] items-center justify-center px-6 text-sm text-[color:var(--muted)]">
        Ładowanie mapy…
      </div>
    ),
  }
);

export default function AnalizyWyborczePage() {
  return (
    <MapErrorBoundary>
      <DemographicMapView />
    </MapErrorBoundary>
  );
}
