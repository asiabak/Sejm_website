"use client";

import dynamic from "next/dynamic";

const DemographicMapView = dynamic(() => import("./DemographicMapView"), {
  ssr: false,
  loading: () => (
    <div className="w-full max-w-6xl mx-auto p-4 space-y-4 animate-pulse">
      <div className="h-24 bg-slate-200 rounded-xl" />
      <div className="h-14 bg-slate-100 rounded-xl" />
      <div className="h-[580px] bg-slate-200 rounded-xl flex items-center justify-center text-slate-500 text-sm font-medium">
        Wczytywanie mapy gmin...
      </div>
    </div>
  ),
});

export default function DemographicMapWrapper() {
  return <DemographicMapView />;
}