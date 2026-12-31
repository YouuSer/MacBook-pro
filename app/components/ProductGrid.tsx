"use client";

import {
  useCallback,
  useMemo,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import { useRouter } from "next/navigation";
import {
  buildFacetOptions,
  getFacetKeysForCategory,
  matchesFacets,
} from "@/lib/catalog-filters";
import {
  buildCatalogStats,
  buildFamilyGroups,
  buildNewArrivals,
  buildTopPicks,
  groupByConfig,
  pickTop,
  type OfferGroup,
} from "@/lib/catalog-view";
import { getConfigKey, type DealInsights } from "@/lib/deal-score";
import { getCategoryDefinition, type Category } from "@/lib/product-catalog";
import { formatArrival, formatPrice, getColorLabel } from "@/lib/product-display";
import type { NewPrice } from "@/lib/new-prices";
import type { FavoriteConfig, Product } from "@/lib/types";
import { getVerdict, isDiscouraged } from "@/lib/verdict";
import { CatalogStats } from "./CatalogStats";
import { CatalogToolbar } from "./CatalogToolbar";
import { CategoryNav } from "./CategoryNav";
import { DetailPanel, type DetailTarget } from "./DetailPanel";
import { FamilySection } from "./FamilySection";
import { FavoritesSection } from "./FavoritesSection";
import { FilterSidebar } from "./FilterSidebar";
import { HeroDeal, type HeroPick } from "./HeroDeal";
import { NewArrivals } from "./NewArrivals";
import { ProductCard } from "./ProductCard";
import { SiteHeader } from "./SiteHeader";
import { useCatalogFilters } from "./useCatalogFilters";
import { useExpiredProducts } from "./useExpiredProducts";

interface ProductGridProps {
  products: Product[];
  dealInsights: Map<string, DealInsights>;
  favoriteItems?: FavoriteConfig[];
  newPrices?: NewPrice[];
  canManageFavorites?: boolean;
  headerActions: ReactNode;
}

function getProductFavoriteActionKey(product: Product) {
  return product.favoriteId
    ? `favorite-${product.favoriteId}`
    : `product-${product.partNumber}`;
}

export function ProductGrid({
  products,
  dealInsights,
  favoriteItems = [],
  newPrices = [],
  canManageFavorites = false,
  headerActions,
}: ProductGridProps) {
  const router = useRouter();
  const { expired: unavailableProducts, status: expiredStatus } = useExpiredProducts(products);
  const {
    filters,
    updateFilters,
    toggleFacet,
    selectCategory,
    clearAll,
    hasActiveFilters,
  } = useCatalogFilters();
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [detailTarget, setDetailTarget] = useState<DetailTarget | null>(null);
  const [favoriteActionKey, setFavoriteActionKey] = useState<string | null>(
    null,
  );
  const [favoriteActionError, setFavoriteActionError] = useState<string | null>(
    null,
  );
  const [, startRefreshTransition] = useTransition();
  const closeDetail = useCallback(() => setDetailTarget(null), []);
  const openProduct = useCallback(
    (product: Product) => setDetailTarget({ kind: "product", product }),
    [],
  );

  const availablePartNumbers = useMemo(
    () => new Set(products.map((product) => product.partNumber)),
    [products],
  );
  const allProducts = useMemo(
    () => [...products, ...unavailableProducts],
    [products, unavailableProducts],
  );
  const categoryCounts = useMemo(() => {
    const counts = new Map<Category, number>();
    products.forEach((product) =>
      counts.set(product.category, (counts.get(product.category) ?? 0) + 1),
    );
    return counts;
  }, [products]);
  const verdicts = useMemo(
    () =>
      new Map(
        products.map((product) => [
          product.partNumber,
          getVerdict(
            product,
            newPrices,
            dealInsights.get(product.partNumber)?.configMedianPrice ?? null,
          ),
        ]),
      ),
    [products, newPrices, dealInsights],
  );
  const isPromotable = useCallback(
    (product: Product) => !isDiscouraged(verdicts.get(product.partNumber)),
    [verdicts],
  );

  const facetGroups = useMemo(
    () =>
      buildFacetOptions({
        products: allProducts,
        isAvailable: (product) => availablePartNumbers.has(product.partNumber),
        state: filters,
        colorLabel: getColorLabel,
      }),
    [allProducts, availablePartNumbers, filters],
  );

  const families = useMemo(
    () =>
      buildFamilyGroups({
        available: products,
        expired: unavailableProducts,
        filters,
        dealInsights,
      }),
    [products, unavailableProducts, filters, dealInsights],
  );

  const visibleAvailable = families.reduce(
    (sum, group) => sum + group.available.length,
    0,
  );
  const visibleExpired = families.reduce(
    (sum, group) => sum + group.expired.length,
    0,
  );

  const visibleOffers = families.reduce(
    (sum, group) => sum + group.available.reduce((count, { offers }) => count + offers.length, 0),
    0,
  );
  const hiddenExpired = useMemo(
    () =>
      filters.includeExpired || families.length > 0
        ? 0
        : new Set(
            unavailableProducts
              .filter((product) => product.category === filters.category && matchesFacets(product, filters))
              .map(getConfigKey),
          ).size,
    [filters, families, unavailableProducts],
  );
  // Coloris de la configuration ouverte : en stock si elle l'est, sinon ses anciens passages.
  const detailVariants = useMemo(() => {
    if (detailTarget?.kind !== "product") {
      return [];
    }

    const key = getConfigKey(detailTarget.product);
    const isAvailable = availablePartNumbers.has(detailTarget.product.partNumber);
    const sameConfig = (isAvailable ? products : unavailableProducts).filter(
      (product) => getConfigKey(product) === key,
    );
    return groupByConfig(sameConfig)[0]?.offers ?? [];
  }, [detailTarget, products, unavailableProducts, availablePartNumbers]);

  const topPartNumbers = useMemo(
    () =>
      new Set(
        families.flatMap((group) => {
          const top = pickTop(
            group.available.map(({ lead }) => lead).filter(isPromotable),
            dealInsights,
          );
          return top ? [top.partNumber] : [];
        }),
      ),
    [families, dealInsights, isPromotable],
  );

  const heroPicks = useMemo<HeroPick[]>(
    () =>
      buildTopPicks({
        available: products.filter(isPromotable),
        category: filters.category,
        dealInsights,
      }).map(({ product, insights }) => ({
        product,
        score: insights.dealScore,
        reasons: insights.reasons,
        label: `Top ${product.productLineLabel}`,
        verdict: verdicts.get(product.partNumber) ?? null,
      })),
    [products, filters.category, dealInsights, isPromotable, verdicts],
  );

  const newArrivals = useMemo(() => buildNewArrivals(products), [products]);

  const stats = useMemo(
    () => buildCatalogStats(products, filters.category),
    [products, filters.category],
  );

  const activeFilterTags = useMemo(() => {
    const labelsByValue = new Map(
      facetGroups.flatMap((group) =>
        group.options.map(
          (option) => [`${group.key}:${option.value}`, option.label] as const,
        ),
      ),
    );

    const facetTags = getFacetKeysForCategory(filters.category).flatMap((key) =>
      filters.facets[key].map((value) => ({
        key: `${key}:${value}`,
        label: labelsByValue.get(`${key}:${value}`) ?? value,
        onRemove: () => toggleFacet(key, value),
      })),
    );

    return filters.maxPrice === null
      ? facetTags
      : [
          {
            key: "max",
            label: `Jusqu'à ${formatPrice(filters.maxPrice)}`,
            onRemove: () => updateFilters({ maxPrice: null }),
          },
          ...facetTags,
        ];
  }, [facetGroups, filters, toggleFacet, updateFilters]);

  async function refreshAfterFavoriteAction() {
    startRefreshTransition(() => {
      router.refresh();
    });
  }

  async function handleAddFavorite(partNumber: string) {
    setFavoriteActionKey(`product-${partNumber}`);
    setFavoriteActionError(null);

    try {
      const response = await fetch("/api/admin/favorites", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ partNumber }),
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Ajout du favori impossible.");
      }

      await refreshAfterFavoriteAction();
    } catch (error) {
      setFavoriteActionError(
        error instanceof Error ? error.message : "Ajout du favori impossible.",
      );
    } finally {
      setFavoriteActionKey(null);
    }
  }

  async function handleRemoveFavorite(favoriteId: number) {
    setFavoriteActionKey(`favorite-${favoriteId}`);
    setFavoriteActionError(null);

    try {
      const response = await fetch(`/api/admin/favorites/${favoriteId}`, {
        method: "DELETE",
      });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Suppression du favori impossible.");
      }

      await refreshAfterFavoriteAction();
    } catch (error) {
      setFavoriteActionError(
        error instanceof Error
          ? error.message
          : "Suppression du favori impossible.",
      );
    } finally {
      setFavoriteActionKey(null);
    }
  }

  async function handleToggleProductFavorite(product: Product) {
    if (!canManageFavorites) {
      return;
    }

    if (product.favoriteId) {
      await handleRemoveFavorite(product.favoriteId);
      return;
    }

    await handleAddFavorite(product.partNumber);
  }

  const sidebar = (
    <FilterSidebar
      groups={facetGroups}
      selected={filters.facets}
      onToggle={toggleFacet}
      favoritesOnly={filters.favoritesOnly}
      onToggleFavoritesOnly={() =>
        updateFilters({ favoritesOnly: !filters.favoritesOnly })
      }
      includeExpired={filters.includeExpired}
      onToggleIncludeExpired={() =>
        updateFilters({ includeExpired: !filters.includeExpired })
      }
      maxPrice={filters.maxPrice}
      onMaxPriceChange={(maxPrice) => updateFilters({ maxPrice })}
      hasActiveFilters={hasActiveFilters}
      onClearAll={clearAll}
    />
  );

  const renderCard = ({ key, lead: product, offers }: OfferGroup, isExpired: boolean, footnote?: string) => (
    <ProductCard
      key={key}
      offers={offers}
      isExpired={isExpired}
      footnote={footnote}
      verdict={isExpired ? null : verdicts.get(product.partNumber)}
      isTop={!isExpired && topPartNumbers.has(product.partNumber)}
      onOpen={openProduct}
      canManageFavorite={canManageFavorites}
      favoriteBusy={favoriteActionKey === getProductFavoriteActionKey(product)}
      onToggleFavorite={() => void handleToggleProductFavorite(product)}
    />
  );

  const categoryLabel = getCategoryDefinition(filters.category).label;

  return (
    <>
      <SiteHeader actions={headerActions}>
        <CategoryNav
          active={filters.category}
          counts={categoryCounts}
          onSelect={selectCategory}
        />
        <label className="hidden h-9 w-56 shrink-0 items-center gap-2 rounded-[10px] bg-[var(--surface-secondary)] px-3 focus-within:ring-2 focus-within:ring-[var(--accent-blue)] md:flex xl:w-64">
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="shrink-0 text-[var(--text-secondary)]"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={filters.query}
            onChange={(event) => updateFilters({ query: event.target.value })}
            placeholder="Rechercher (ex. M4 Pro 24 Go)"
            aria-label="Rechercher une offre"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
          />
        </label>
      </SiteHeader>

      <main className="mx-auto max-w-7xl px-4 pb-16 pt-8">
        <label className="mb-6 flex h-11 items-center gap-2 rounded-xl bg-[var(--surface)] px-4 focus-within:ring-2 focus-within:ring-[var(--accent-blue)] md:hidden">
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            className="shrink-0 text-[var(--text-secondary)]"
            aria-hidden
          >
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            type="search"
            value={filters.query}
            onChange={(event) => updateFilters({ query: event.target.value })}
            placeholder="Rechercher (ex. M4 Pro 24 Go)"
            aria-label="Rechercher une offre"
            className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--text-tertiary)]"
          />
        </label>

        {favoriteActionError && (
          <div className="mb-6 rounded-2xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            {favoriteActionError}
          </div>
        )}

        {!hasActiveFilters && (
          <NewArrivals
            arrivals={newArrivals}
            renderCard={(arrival) => renderCard(arrival, false, formatArrival(arrival.arrivedAt))}
          />
        )}

        <FavoritesSection
          favorites={favoriteItems}
          canManage={canManageFavorites}
          busyKey={favoriteActionKey}
          onOpen={(favoriteId) =>
            setDetailTarget({ kind: "favorite", favoriteId })
          }
          onRemove={(favoriteId) => void handleRemoveFavorite(favoriteId)}
        />

        {!hasActiveFilters && (
          <div className="mb-10 flex flex-col gap-6 lg:flex-row lg:items-stretch">
            {heroPicks.length > 0 && (
              <div className="min-w-0 lg:flex-[2]">
                <HeroDeal
                  key={filters.category}
                  picks={heroPicks}
                  categoryLabel={categoryLabel}
                  onOpen={openProduct}
                />
              </div>
            )}
            <div className="lg:flex-1">
              <CatalogStats stats={stats} categoryLabel={categoryLabel} />
            </div>
          </div>
        )}

        <div className="flex items-start gap-8">
          <aside
            aria-label="Filtres"
            className="sticky top-32 hidden max-h-[calc(100vh-9rem)] w-60 shrink-0 overflow-y-auto pb-8 lg:block"
          >
            {sidebar}
          </aside>

          <div className="min-w-0 flex-1">
            <CatalogToolbar
              sort={filters.sort}
              onSortChange={(sort) => updateFilters({ sort })}
              configCount={visibleAvailable}
              offerCount={visibleOffers}
              expiredCount={filters.includeExpired ? visibleExpired : null}
              tags={activeFilterTags}
              onOpenFilters={() => setFiltersOpen(true)}
            />

            {filters.includeExpired && expiredStatus !== "ready" && (
              <p role="status" className="mb-6 text-sm text-[var(--text-secondary)]">
                {expiredStatus === "loading"
                  ? "Chargement des offres expirées…"
                  : "Impossible de charger les offres expirées. Recharge la page pour réessayer."}
              </p>
            )}

            {families.length === 0 ? (
              <div className="py-20 text-center">
                <p className="mb-3 text-base text-[var(--text-secondary)]">
                  {hasActiveFilters
                    ? "Rien en stock ne correspond à vos filtres"
                    : "Aucune offre reconditionnée dans cette catégorie pour le moment"}
                </p>
                {hiddenExpired > 0 && (
                  <button
                    type="button"
                    onClick={() => updateFilters({ includeExpired: true })}
                    className="mb-4 block w-full text-sm font-medium text-[var(--accent-blue)] hover:underline"
                  >
                    {hiddenExpired > 1
                      ? `Voir les ${hiddenExpired} configurations déjà passées`
                      : "Voir la configuration déjà passée"}
                  </button>
                )}
                {hasActiveFilters && (
                  <button
                    onClick={clearAll}
                    className="text-sm text-[var(--accent-blue)] hover:underline"
                  >
                    Réinitialiser les filtres
                  </button>
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-12">
                {families.map((group) => (
                  <FamilySection
                    key={group.productLine}
                    group={group}
                    expandExpired={hasActiveFilters}
                    renderCard={renderCard}
                  />
                ))}
              </div>
            )}
          </div>
        </div>
      </main>

      {filtersOpen && (
        <div
          className="fixed inset-0 z-[60] lg:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Filtres"
        >
          <button
            type="button"
            className="absolute inset-0 bg-black/40"
            aria-label="Fermer les filtres"
            onClick={() => setFiltersOpen(false)}
          />
          <div className="absolute inset-x-0 bottom-0 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-[var(--bg)] px-4 pb-6 pt-5">
            {sidebar}
            <button
              type="button"
              onClick={() => setFiltersOpen(false)}
              className="sticky bottom-0 mt-6 w-full rounded-xl bg-[var(--accent-blue)] py-3.5 text-base font-semibold text-white"
            >
              Voir{" "}
              {visibleAvailable + visibleExpired}{" "}
              {visibleAvailable + visibleExpired > 1 ? "configurations" : "configuration"}
            </button>
          </div>
        </div>
      )}

      <DetailPanel
        target={detailTarget}
        verdict={
          detailTarget?.kind === "product"
            ? verdicts.get(detailTarget.product.partNumber)
            : null
        }
        variants={detailVariants}
        onSelect={openProduct}
        onClose={closeDetail}
      />
    </>
  );
}
