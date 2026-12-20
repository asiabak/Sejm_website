"use client";

import { InsightCard as InsightCardType } from "@/lib/data";
import { gradientOf } from "@/lib/palette";

interface Props {
  card: InsightCardType;
  index?: number;
}

/**
 * Wspólna karta wniosku — używana w zakładce „Wrapped" i „Tematy",
 * dzięki czemu obie zakładki mają identyczny, nowoczesny layout.
 */
export default function InsightCard({ card, index = 0 }: Props) {
  const accent = card.accent;
  return (
    <article
      className="wrapped-card"
      style={
        {
          "--card-accent": accent,
          animationDelay: `${Math.min(index * 40, 500)}ms`,
          background: `linear-gradient(180deg, #161A2C, #1D2238), ${gradientOf(accent)}`,
        } as React.CSSProperties
      }
    >
      <div className="card-kicker">{card.kicker}</div>
      {card.bigNum ? (
        <div>
          <div className="card-bignum">{card.bigNum}</div>
          <div className="card-head" style={{ fontSize: "1rem", marginTop: 4 }}>
            {card.head}
          </div>
        </div>
      ) : (
        <div className="card-head">{card.head}</div>
      )}
      <div className="card-body">{card.body}</div>
    </article>
  );
}
