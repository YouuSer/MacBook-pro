"use client";

import { useState, type ReactNode } from "react";
import type { NewArrival } from "@/lib/catalog-view";

// Nombre de cartes visibles d'un coup sur grand écran.
const ROW_COUNT = 4;

interface NewArrivalsProps {
  arrivals: NewArrival[];
  renderCard: (arrival: NewArrival) => ReactNode;
}

export function NewArrivals({ arrivals, renderCard }: NewArrivalsProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <section aria-labelledby="new-arrivals" className="mb-10">
      <div className="mb-4 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h2 id="new-arrivals" className="text-2xl font-semibold tracking-tight">
          Nouveautés du jour
        </h2>
        <span className="text-sm text-[var(--text-secondary)]">
          {arrivals.length > 0
            ? `${arrivals.length} configuration${arrivals.length > 1 ? "s" : ""} en 24 h, toutes catégories`
            : "Rien de nouveau ces dernières 24 h"}
        </span>
        {arrivals.length > ROW_COUNT && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="ml-auto text-sm font-medium text-[var(--accent-blue)] hover:underline"
          >
            {expanded ? "Réduire" : `Tout voir (${arrivals.length})`}
          </button>
        )}
      </div>
      {arrivals.length > 0 && (
        <div
          className={`grid gap-4 ${
            expanded
              ? "grid-cols-[repeat(auto-fill,minmax(240px,1fr))]"
              : "auto-cols-[minmax(240px,1fr)] grid-flow-col overflow-x-auto pb-3"
          }`}
        >
          {arrivals.map(renderCard)}
        </div>
      )}
    </section>
  );
}
