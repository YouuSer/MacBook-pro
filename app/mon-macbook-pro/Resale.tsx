"use client";

import { useSyncExternalStore } from "react";
import { formatPrice } from "@/lib/product-display";
import { parseMaxPrice } from "@/lib/product-filters";

const STORAGE_KEY = "resale-price";
const CHANGE_EVENT = "resale-price-change";
const MAX_RESALE = 5000;

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function parseResale(value: string | null) {
  const amount = Math.round(parseMaxPrice(value) ?? 0);
  return amount <= MAX_RESALE ? amount : 0;
}

// Le montant reste dans ce navigateur : il n'est jamais envoyé au site.
function useResale() {
  return useSyncExternalStore(
    subscribe,
    () => parseResale(localStorage.getItem(STORAGE_KEY)),
    () => 0
  );
}

export function ResaleCost({ costs }: { costs: Array<{ label: string; price: number }> }) {
  const resale = useResale();

  return (
    <div className="mt-8 flex flex-col gap-5 rounded-2xl bg-[var(--surface-secondary)] p-5 sm:flex-row sm:items-center sm:gap-10">
      <label className="shrink-0 text-sm">
        <span className="block font-semibold">Revente de ton M1 Pro</span>
        <span className="mt-2 flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={resale || ""}
            placeholder="Ton estimation"
            aria-label="Prix de revente estimé, en euros"
            onChange={(event) => {
              const next = Math.round(parseMaxPrice(event.target.value) ?? 0);
              if (next <= MAX_RESALE) {
                localStorage.setItem(STORAGE_KEY, String(next));
                window.dispatchEvent(new Event(CHANGE_EVENT));
              }
            }}
            className="h-10 w-36 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-right tabular-nums outline-none focus:border-[var(--accent-blue)]"
          />
          €
        </span>
      </label>
      {resale > 0 ? (
        <dl aria-live="polite" className="flex flex-wrap gap-x-10 gap-y-4">
          {costs.map(({ label, price }) => (
            <div key={label}>
              <dt className="text-[13px] text-[var(--text-secondary)]">{label}, coût réel</dt>
              <dd className="mt-0.5 text-xl font-semibold tabular-nums tracking-[-0.3px]">{formatPrice(price - resale)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="max-w-[46ch] text-sm leading-relaxed text-[var(--text-secondary)]">
          Indique ce que tu penses en tirer pour voir ce que chaque Mac te coûterait vraiment. Le montant reste dans ce navigateur.
        </p>
      )}
    </div>
  );
}

export function AfterResale({ price }: { price: number }) {
  const resale = useResale();
  return resale > 0 ? <> · {formatPrice(price - resale)} après revente</> : null;
}
