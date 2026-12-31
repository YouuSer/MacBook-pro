import Link from "next/link";
import { hasAdminSession, isAdminTokenConfigured } from "@/lib/admin-auth";
import { toApiError } from "@/lib/api-error";
import { loadCatalog } from "@/lib/catalog-data";
import { inspectDbConfig } from "@/lib/db";
import type { NewPrice } from "@/lib/new-prices";
import { loadFreshNewPrices } from "@/lib/new-prices-store";
import { isScanStale } from "@/lib/scan-health";
import { ProductGrid } from "./components/ProductGrid";
import { ScrapeButton } from "./components/ScrapeButton";
import { SiteHeader } from "./components/SiteHeader";
import { ThemeToggle } from "./components/ThemeToggle";

export const dynamic = "force-dynamic";

function formatParisDateTime(value: string) {
  return new Date(value).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
  });
}

export default async function Home() {
  let catalog: Awaited<ReturnType<typeof loadCatalog>> | null = null;
  let newPrices: NewPrice[] = [];
  let loadError: ReturnType<typeof toApiError> | null = null;
  const lastDeployedAt = process.env.NEXT_PUBLIC_DEPLOYED_AT ?? null;
  const canManageFavorites = isAdminTokenConfigured()
    ? await hasAdminSession()
    : false;

  const dbConfig = inspectDbConfig();
  const dbTargetLabel =
    dbConfig.kind === "sqlite-local"
      ? `SQLite locale (${dbConfig.target})`
      : dbConfig.kind === "turso"
        ? `Turso (${dbConfig.target})`
        : "configuration invalide";

  try {
    [catalog, newPrices] = await Promise.all([loadCatalog(), loadFreshNewPrices()]);
  } catch (error) {
    loadError = toApiError(error, "PRODUCTS_LOAD_FAILED");
    console.error("Failed to load home page data", error);
  }

  const lastScrapedAt = catalog?.lastScrapedAt ?? null;
  const headerActions = (
    <div className="flex items-center gap-2">
      <Link
        href="/mon-macbook-pro"
        className="rounded-full px-3 py-1.5 text-[13px] font-medium text-[var(--accent-blue)] transition-colors hover:bg-[var(--accent-blue)]/10"
      >
        Mon MacBook Pro
      </Link>
      <Link
        href="/admin/alerts"
        className="rounded-full px-3 py-1.5 text-[13px] text-[var(--text-secondary)] transition-colors hover:text-[var(--fg)]"
      >
        Alertes
      </Link>
      {canManageFavorites && <ScrapeButton />}
      <ThemeToggle />
    </div>
  );

  const isStale = isScanStale(lastScrapedAt, new Date().getTime());

  return (
    <>
      {isStale && lastScrapedAt && (
        <p role="status" className="bg-[var(--badge-top-bg)] px-4 py-2.5 text-center text-sm font-medium text-[var(--badge-top-fg)]">
          Suivi en panne : ces offres datent du {formatParisDateTime(lastScrapedAt)}. Vérifie sur le site d&apos;Apple.
        </p>
      )}
      {catalog && (catalog.available.length > 0 || catalog.expired.length > 0) ? (
        <ProductGrid
          products={catalog.available}
          dealInsights={catalog.dealInsights}
          favoriteItems={catalog.favorites}
          newPrices={newPrices}
          canManageFavorites={canManageFavorites}
          headerActions={headerActions}
        />
      ) : (
        <>
          <SiteHeader actions={headerActions} />
          <main className="max-w-7xl mx-auto px-4 py-6">
            {loadError ? (
              <div className="max-w-2xl mx-auto py-16">
                <div className="rounded-3xl border border-red-500/20 bg-red-500/8 px-6 py-5 text-left">
                  <p className="text-base font-semibold text-[var(--text-primary)] mb-2">
                    Impossible de charger les produits
                  </p>
                  <p className="text-sm text-[var(--text-secondary)]">
                    {loadError.error}
                  </p>
                  <p className="mt-3 text-xs text-[var(--text-tertiary)]">
                    Source DB : {dbTargetLabel}
                  </p>
                  {dbConfig.kind === "invalid" && dbConfig.error && (
                    <p className="mt-1 text-xs text-[var(--text-tertiary)]">
                      Détail config : {dbConfig.error}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="text-center py-20">
                <p className="text-base text-[var(--text-secondary)] mb-4">
                  Aucune offre reconditionnée pour le moment
                </p>
                <p className="text-sm text-[var(--text-tertiary)]">
                  Lancez un premier scan en appelant{" "}
                  <code className="bg-[var(--surface-secondary)] px-2 py-1 rounded-lg text-[var(--accent-green)] text-xs">
                    /api/scrape
                  </code>
                </p>
              </div>
            )}
          </main>
        </>
      )}
      {(lastScrapedAt || lastDeployedAt) && (
        <footer className="py-6">
          <div className="mx-auto flex max-w-7xl flex-col items-center gap-1 px-4 text-center text-[11px] text-[var(--text-tertiary)] sm:flex-row sm:justify-center sm:gap-4">
            {lastScrapedAt && (
              <span>Dernier scan réussi : {formatParisDateTime(lastScrapedAt)}</span>
            )}
            {lastDeployedAt && (
              <span>Dernier déploiement : {formatParisDateTime(lastDeployedAt)}</span>
            )}
          </div>
        </footer>
      )}
    </>
  );
}
