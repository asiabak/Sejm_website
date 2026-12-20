"use client";

import { computeWrappedSections } from "@/lib/data";
import InsightCard from "./InsightCard";

/** Zakładka 1 — „Twój Wrapped": sekcje kart z hot take'ami. */
export default function WrappedView() {
  const sections = computeWrappedSections();

  return (
    <div className="mx-auto w-full max-w-[1320px] px-6 pb-20">
      {/* Sekcja hero — najważniejsze liczby na samej górze */}
      {sections[0]?.title === "" && (
        <div className="mt-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {sections[0].cards.map((card, i) => (
              <InsightCard key={card.kicker + i} card={card} index={i} />
            ))}
          </div>
        </div>
      )}

      {sections.map((section, si) => {
        if (section.title === "") return null;
        return (
          <div key={si}>
            <div className="section-row">
              <span className="section-title">{section.title}</span>
              <span className="section-rule" />
            </div>
            <div className="cards-grid">
              {section.cards.map((card, i) => (
                <InsightCard key={si + "-" + i} card={card} index={i} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
