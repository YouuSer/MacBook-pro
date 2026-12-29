import type { NewPrice } from "@/lib/new-prices";
import { describeNewPriceTrend, formatPrice, formatShortDate } from "@/lib/product-display";
import type { Verdict, VerdictKind } from "@/lib/verdict";
import { PriceSparkline } from "./PriceSparkline";

const VERDICT_CLASSES: Record<VerdictKind, string> = {
  good: "bg-[var(--badge-new-bg)] text-[var(--badge-new-fg)]",
  fair: "bg-[var(--badge-muted-bg)] text-[var(--badge-muted-fg)]",
  compare: "bg-[var(--badge-muted-bg)] text-[var(--badge-muted-fg)]",
  wait: "bg-[var(--badge-top-bg)] text-[var(--badge-top-fg)]",
  "take-new": "bg-[var(--badge-top-bg)] text-[var(--badge-top-fg)]",
};

export function VerdictNote({ verdict, showPrices = true }: { verdict: Verdict; showPrices?: boolean }) {
  const best = showPrices ? verdict.newOffers[0] : null;
  const successor = showPrices ? verdict.successor : null;

  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className={`rounded-[10px] px-3 py-2 leading-snug ${VERDICT_CLASSES[verdict.kind]}`}>
        <p className="text-[13px] font-semibold">{verdict.label}</p>
        <p>{verdict.reason}</p>
      </div>
      {best && (
        <p className="text-[var(--text-secondary)]">
          Neuf {formatPrice(best.price)} · {best.seller}, {formatShortDate(best.checkedAt)}
        </p>
      )}
      {successor && (
        <p className="text-[var(--text-secondary)]">
          {successor.chip} neuf {formatPrice(successor.offer.price)} · {successor.offer.seller},{" "}
          {formatShortDate(successor.offer.checkedAt)}
        </p>
      )}
    </div>
  );
}

function OfferRow({ offer, prefix }: { offer: NewPrice; prefix?: string }) {
  const trend = describeNewPriceTrend(offer.history);

  return (
    <li className="py-2.5 text-sm">
      <div className="flex items-baseline justify-between gap-4">
        <span className="min-w-0">
          {offer.url ? (
            <a href={offer.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-blue)] hover:underline">
              {offer.seller}
            </a>
          ) : (
            offer.seller
          )}
          <span className="block text-xs text-[var(--text-secondary)]">
            {prefix && `${prefix} · `}relevé le {formatShortDate(offer.checkedAt)}
          </span>
        </span>
        <span className="shrink-0 font-semibold tabular-nums">{formatPrice(offer.price)}</span>
      </div>
      {trend && <p className="mt-1 text-xs text-[var(--text-secondary)]">{trend}</p>}
      <PriceSparkline prices={offer.history?.map((entry) => entry.price) ?? []} />
    </li>
  );
}

export function NewPriceList({ verdict }: { verdict: Verdict }) {
  return (
    <ul className="divide-y divide-[var(--border)]">
      {verdict.newOffers.map((offer) => (
        <OfferRow key={offer.id} offer={offer} prefix="Même configuration" />
      ))}
      {verdict.successor && (
        <OfferRow offer={verdict.successor.offer} prefix={verdict.successor.offer.label} />
      )}
    </ul>
  );
}
