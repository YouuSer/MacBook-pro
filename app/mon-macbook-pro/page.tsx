import type { Metadata } from "next";
import Link from "next/link";
import { desc, eq, inArray, like } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { buildMyMacView, type MyMacPick } from "@/lib/my-mac";
import { loadFreshNewPrices } from "@/lib/new-prices-store";
import { describeNewPriceTrend, formatCapacity, formatPrice, formatShortDate } from "@/lib/product-display";
import { buildProducts } from "@/lib/product-view";
import { formatDays, formatStockTime, RECENT_DAYS, type AdviceKind } from "@/lib/restock";
import { isScanStale } from "@/lib/scan-health";
import { priceHistory, products, scrapeRuns } from "@/lib/schema";
import { WATCHLIST } from "@/lib/watchlist";
import { SiteHeader } from "../components/SiteHeader";
import { StockTimeline } from "../components/StockTimeline";
import { ThemeToggle } from "../components/ThemeToggle";
import { AfterResale, ResaleCost } from "./Resale";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Mon MacBook Pro - Refurb Monitor",
  description: "Acheter maintenant ou attendre : le classement des MacBook Pro 14 pouces reconditionnés et leurs retours en stock.",
};

const ADVICE_CLASSES: Record<AdviceKind, string> = {
  buy: "bg-[var(--badge-new-bg)] text-[var(--badge-new-fg)]",
  wait: "bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]",
  skip: "bg-[var(--badge-top-bg)] text-[var(--badge-top-fg)]",
  "over-budget": "bg-[var(--badge-muted-bg)] text-[var(--badge-muted-fg)]",
  unknown: "bg-[var(--badge-muted-bg)] text-[var(--badge-muted-fg)]",
};

async function loadView(now: number) {
  const db = getDb();
  const macBookPros = db
    .select({ partNumber: products.partNumber })
    .from(products)
    .where(like(products.title, "%MacBook Pro%"));
  const [rows, historyRows, successfulRuns, newPrices] = await Promise.all([
    db.select().from(products).where(like(products.title, "%MacBook Pro%")),
    db.select().from(priceHistory).where(inArray(priceHistory.partNumber, macBookPros)),
    db
      .select({ scrapedAt: scrapeRuns.scrapedAt })
      .from(scrapeRuns)
      .where(eq(scrapeRuns.status, "success"))
      .orderBy(desc(scrapeRuns.scrapedAt))
      .limit(60),
    loadFreshNewPrices(),
  ]);
  const lastScrapedAt = successfulRuns[0]?.scrapedAt ?? null;
  const view = buildMyMacView({
    products: buildProducts({ rows, historyRows, successfulRuns, favoriteRows: [] }),
    history: historyRows,
    newPrices,
    lastScrapedAt,
    now,
  });

  return { ...view, lastScrapedAt };
}

function getName({ mac }: MyMacPick) {
  return `${mac.chip} ${formatCapacity(mac.memory)}, ${formatCapacity(mac.storage)}${mac.nano ? ", nano-texturé" : ""}`;
}

function Fact({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div>
      <dt className="text-[13px] text-[var(--text-secondary)]">{label}</dt>
      <dd className="mt-0.5 text-xl font-semibold tabular-nums tracking-[-0.3px]">{value}</dd>
      {detail && <dd className="mt-0.5 text-[13px] text-[var(--text-secondary)]">{detail}</dd>}
    </div>
  );
}

function AppleLink({ pick }: { pick: MyMacPick }) {
  return pick.isAvailable && pick.product ? (
    <a
      href={pick.product.productUrl}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex rounded-full bg-[var(--accent-blue)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-blue-hover)]"
    >
      Voir sur Apple
    </a>
  ) : null;
}

function AnswerPanel({ pick, kind, others, now }: { pick: MyMacPick; kind: "buy" | "wait"; others: MyMacPick[]; now: number }) {
  const stats = pick.stats!;

  return (
    <section aria-labelledby="answer" className="rounded-[22px] bg-[var(--surface)] p-6 sm:p-9">
      <div className="grid gap-8 lg:grid-cols-[1fr_auto] lg:items-center lg:gap-14">
        <div>
          <h1 id="answer" className="max-w-[18ch] text-[clamp(2rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.025em] text-balance">
            {kind === "buy" ? "Achète" : "Attends"} le {getName(pick)}.
          </h1>
          <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-[var(--text-secondary)]">
            {pick.advice.reason}
            {kind === "wait" &&
              ` Quand il revient, il reste en général ${formatStockTime(stats.typicalStockHours)} : l'alerte est le plus sûr moyen de ne pas le rater.`}
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-4">
            <AppleLink pick={pick} />
            {kind === "wait" && (
              <Link
                href="/admin/alerts"
                className="inline-flex rounded-full bg-[var(--accent-blue)] px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-blue-hover)]"
              >
                Régler mon alerte
              </Link>
            )}
            {others.length > 0 && (
              <p className="text-sm text-[var(--text-secondary)]">
                En stock en attendant : {others.map(getName).join(" ; ")}
              </p>
            )}
          </div>
        </div>
        {pick.product?.imageUrl && (
          <div className="hidden h-52 w-80 items-center justify-center rounded-2xl bg-[var(--image-tile)] lg:flex">
            <img src={pick.product.imageUrl} alt="" className="h-40 max-w-[85%] object-contain mix-blend-multiply" />
          </div>
        )}
      </div>

      <dl className="mt-9 grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-4">
        <Fact
          label={pick.isAvailable ? "Prix actuel" : "Dernier prix"}
          value={formatPrice(stats.lastPrice)}
          detail={`Plus bas vu : ${formatPrice(stats.lowestPrice)}`}
        />
        <Fact
          label="Dernier passage"
          value={pick.isAvailable ? "En stock" : formatShortDate(stats.lastSeenAt)}
          detail={pick.isAvailable ? undefined : `Il y a ${formatDays(stats.absentDays)}`}
        />
        <Fact
          label={`Retours en ${RECENT_DAYS} jours`}
          value={String(stats.recentReturns)}
          detail={stats.typicalAbsenceDays === null ? undefined : `Absence habituelle : ${formatDays(stats.typicalAbsenceDays)}`}
        />
        {pick.newOffer && (
          <Fact
            label={`${pick.newOffer.label}, ${pick.newOffer.offer.seller}`}
            value={formatPrice(pick.newOffer.offer.price)}
            detail={[
              `${formatPrice(pick.newOffer.offer.price - stats.lastPrice)} de plus`,
              describeNewPriceTrend(pick.newOffer.offer.history),
            ]
              .filter(Boolean)
              .join(". ")}
          />
        )}
      </dl>

      <ResaleCost
        costs={[
          { label: getName(pick), price: stats.lastPrice },
          ...(pick.newOffer ? [{ label: pick.newOffer.label, price: pick.newOffer.offer.price }] : []),
        ]}
      />

      <div className="mt-8">
        <h2 className="mb-2 text-[13px] text-[var(--text-secondary)]">En stock ces six derniers mois</h2>
        <StockTimeline periods={stats.periods} now={now} size="large" />
      </div>
    </section>
  );
}

function RankingRow({ pick, rank, now }: { pick: MyMacPick; rank: number; now: number }) {
  const { stats, advice, newOffer } = pick;

  return (
    <li className="grid gap-x-8 gap-y-4 px-5 py-6 sm:px-7 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <div className="flex gap-4">
        <span className="w-5 shrink-0 text-xl font-semibold tabular-nums leading-7 text-[var(--text-secondary)]">{rank}</span>
        <div className="min-w-0">
          <h3 className="text-xl font-semibold leading-7 tracking-[-0.3px]">{getName(pick)}</h3>
          <p className="mt-1 max-w-[52ch] text-sm leading-relaxed text-[var(--text-secondary)]">{pick.mac.reason}</p>
        </div>
      </div>

      <div className="min-w-0 pl-9 lg:pl-0">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {stats && <span className="text-xl font-semibold tabular-nums">{formatPrice(stats.lastPrice)}</span>}
          <span className="text-[13px] text-[var(--text-secondary)]">
            {pick.isAvailable
              ? "en stock maintenant"
              : stats
                ? `vu il y a ${formatDays(stats.absentDays)}`
                : null}
            {newOffer && ` · ${newOffer.label} ${formatPrice(newOffer.offer.price)}`}
            {stats && <AfterResale price={stats.lastPrice} />}
          </span>
        </div>
        {stats && (
          <div className="mt-3">
            <StockTimeline periods={stats.periods} now={now} />
          </div>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className={`rounded-full px-3 py-1 text-[13px] font-semibold ${ADVICE_CLASSES[advice.kind]}`}>{advice.label}</span>
          <span className="min-w-0 flex-1 basis-56 text-[13px] leading-snug">{advice.reason}</span>
          <AppleLink pick={pick} />
        </div>
      </div>
    </li>
  );
}

export default async function MyMacBookPage() {
  const now = new Date().getTime();
  let view: Awaited<ReturnType<typeof loadView>> | null = null;

  try {
    view = await loadView(now);
  } catch (error) {
    console.error("Failed to load the MacBook Pro page", error);
  }

  const answer = view?.answer;

  return (
    <>
      <SiteHeader
        actions={
          <>
            <Link href="/" className="rounded-full px-3 py-1.5 text-[13px] text-[var(--text-secondary)] transition-colors hover:text-[var(--fg)]">
              Catalogue
            </Link>
            <ThemeToggle />
          </>
        }
      />
      <main className="mx-auto flex max-w-6xl flex-col gap-12 px-4 py-8 sm:py-10">
        {!view ? (
          <p role="alert" className="py-20 text-center text-[var(--text-secondary)]">
            Impossible de lire l&apos;historique pour le moment. Recharge la page dans quelques instants.
          </p>
        ) : (
          <>
            {isScanStale(view.lastScrapedAt, now) && (
              <p role="status" className="-mb-6 rounded-2xl bg-[var(--badge-top-bg)] px-5 py-3 text-sm font-medium text-[var(--badge-top-fg)]">
                Suivi en panne : le stock affiché n&apos;est plus à jour. Vérifie sur le site d&apos;Apple.
              </p>
            )}

            {answer && answer.kind !== "none" ? (
              <AnswerPanel
                pick={answer.pick}
                kind={answer.kind}
                others={view.picks.filter((pick) => pick !== answer.pick && pick.advice.kind === "buy")}
                now={now}
              />
            ) : (
              <section className="rounded-[22px] bg-[var(--surface)] p-6 sm:p-9">
                <h1 className="text-[clamp(2rem,5vw,3.5rem)] font-semibold leading-[1.05] tracking-[-0.025em]">Regarde plutôt le neuf.</h1>
                <p className="mt-4 max-w-[60ch] text-[17px] leading-relaxed text-[var(--text-secondary)]">
                  Aucun Mac de la sélection n&apos;est en stock à bon prix, et aucun ne revient assez souvent pour conseiller d&apos;attendre.
                </p>
              </section>
            )}

            <section aria-labelledby="ranking">
              <h2 id="ranking" className="text-2xl font-semibold tracking-[-0.4px]">Mon classement</h2>
              <p className="mt-1 max-w-[65ch] text-sm text-[var(--text-secondary)]">
                MacBook Pro 14 pouces reconditionnés par Apple, budget {formatPrice(WATCHLIST.maxPrice)}. Le bleu indique les périodes en stock.
              </p>
              <ol className="mt-5 divide-y divide-[var(--border)]/60 rounded-[22px] bg-[var(--surface)]">
                {view.picks.map((pick, index) => (
                  <RankingRow key={pick.key} pick={pick} rank={index + 1} now={now} />
                ))}
              </ol>
              <p className="mt-4 max-w-[75ch] text-[13px] leading-relaxed text-[var(--text-secondary)]">
                Ces conseils reposent sur les retours observés depuis mars 2026. Un retour compte après au moins un jour d&apos;absence.
                Apple n&apos;annonce rien : un Mac peut disparaître du reconditionné sans prévenir.
              </p>
            </section>
          </>
        )}
      </main>
    </>
  );
}
