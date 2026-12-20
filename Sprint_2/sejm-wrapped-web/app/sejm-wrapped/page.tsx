"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import WrappedView from "@/components/WrappedView";
import GraphView from "@/components/GraphView";
import TopicsView from "@/components/TopicsView";
import QaView from "@/components/QaView";

type WrappedTabId = "wrapped" | "graph" | "topics" | "qa";

function SejmWrappedContent() {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const tab: WrappedTabId =
    rawTab === "graph" || rawTab === "topics" || rawTab === "qa"
      ? rawTab
      : "wrapped";

  return (
    <main className="mx-auto max-w-[1320px] px-6 py-4">
      {tab === "wrapped" && <WrappedView key="wrapped" />}
      {tab === "graph" && <GraphView key="graph" />}
      {tab === "topics" && <TopicsView key="topics" />}
      {tab === "qa" && <QaView key="qa" />}
    </main>
  );
}

export default function SejmWrappedPage() {
  return (
    <Suspense fallback={null}>
      <SejmWrappedContent />
    </Suspense>
  );
}