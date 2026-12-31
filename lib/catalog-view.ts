import { matchesFacets, type CatalogFilterState, type SortOption } from "./catalog-filters";
import {
  buildDealContext,
  getConfigKey,
  getDealInsights,
  NOTABLE_DEAL_SCORE,
  type DealInsights,
} from "./deal-score";
import { compareProductLines, type Category } from "./product-catalog";
import { getSortableCapacityValue } from "./product-filters";
import type { Product } from "./types";

// Une configuration et ses coloris. Le premier (lead) la représente sur la carte.
export interface OfferGroup {
  key: string;
  lead: Product;
  offers: Product[];
}

export interface NewArrival extends OfferGroup {
  arrivedAt: string;
}

export interface FamilyGroup {
  productLine: string;
  label: string;
  available: OfferGroup[];
  expired: OfferGroup[];
}

export interface CatalogStatsSummary {
  available: number;
  newToday: number;
  priceDrops: number;
  favoritesAvailable: number;
}

export function sortProducts(
  productList: Product[],
  sort: SortOption,
  dealInsights: Map<string, DealInsights>
) {
  const result = [...productList];

  switch (sort) {
    case "best-deal":
      return result.sort(
        (a, b) =>
          (dealInsights.get(b.partNumber)?.dealScore ?? 0) -
          (dealInsights.get(a.partNumber)?.dealScore ?? 0)
      );
    case "discount":
      return result.sort((a, b) => b.savingsPercent - a.savingsPercent);
    case "price-asc":
      return result.sort((a, b) => a.currentPrice - b.currentPrice);
    case "price-desc":
      return result.sort((a, b) => b.currentPrice - a.currentPrice);
    case "ram-desc":
      return result.sort(
        (a, b) => getSortableCapacityValue(b.memory) - getSortableCapacityValue(a.memory)
      );
    case "storage-desc":
      return result.sort(
        (a, b) => getSortableCapacityValue(b.storage) - getSortableCapacityValue(a.storage)
      );
    case "newest":
      return result.sort(
        (a, b) =>
          new Date(b.appearanceFirstSeen).getTime() - new Date(a.appearanceFirstSeen).getTime()
      );
  }
}

// Le moins cher d'abord ; à prix égal, le dernier vu.
export function groupByConfig(products: Product[]): OfferGroup[] {
  const byKey = new Map<string, Product[]>();
  for (const product of products) {
    const key = getConfigKey(product);
    byKey.set(key, [...(byKey.get(key) ?? []), product]);
  }

  return Array.from(byKey, ([key, group]) => {
    const offers = group.sort(
      (a, b) =>
        a.currentPrice - b.currentPrice ||
        b.lastSeen.localeCompare(a.lastSeen) ||
        a.color.localeCompare(b.color)
    );
    return { key, lead: offers[0], offers };
  });
}

// Pour un Mac absent, le prix utile est celui de son dernier passage, pas le plus bas jamais vu.
function groupExpiredByConfig(products: Product[]) {
  return groupByConfig(products).map((group) => {
    const offers = [...group.offers].sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
    return { ...group, lead: offers[0], offers };
  });
}

function sortGroups(groups: OfferGroup[], sort: SortOption, dealInsights: Map<string, DealInsights>) {
  if (sort === "newest") {
    // Un nouveau coloris suffit à faire remonter la configuration.
    const latest = ({ offers }: OfferGroup) =>
      Math.max(...offers.map((offer) => new Date(offer.appearanceFirstSeen).getTime()));
    return [...groups].sort((a, b) => latest(b) - latest(a));
  }

  const byLead = new Map(groups.map((group) => [group.lead.partNumber, group]));
  return sortProducts(groups.map(({ lead }) => lead), sort, dealInsights).map(
    (lead) => byLead.get(lead.partNumber)!
  );
}

// Offres apparues ou revenues ces dernières 24 h, toutes catégories confondues, la dernière d'abord.
export function buildNewArrivals(available: Product[]): NewArrival[] {
  return groupByConfig(available.filter((product) => product.isNew))
    .map((group) => ({
      ...group,
      arrivedAt: group.offers.map((offer) => offer.appearanceFirstSeen).sort().at(-1)!,
    }))
    .sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt));
}

// Meilleure affaire d'une liste, seulement si son score est assez bon pour être mis en avant.
export function pickTop(products: Product[], dealInsights: Map<string, DealInsights>) {
  const best = products.reduce<Product | null>(
    (current, product) =>
      !current ||
      (dealInsights.get(product.partNumber)?.dealScore ?? 0) >
        (dealInsights.get(current.partNumber)?.dealScore ?? 0)
        ? product
        : current,
    null
  );

  return best && (dealInsights.get(best.partNumber)?.dealScore ?? 0) >= NOTABLE_DEAL_SCORE
    ? best
    : null;
}

function groupByProductLine(products: Product[]) {
  const byLine = new Map<string, Product[]>();
  products.forEach((product) => {
    byLine.set(product.productLine, [...(byLine.get(product.productLine) ?? []), product]);
  });
  return byLine;
}

// Le score compare chaque offre disponible à l'historique de sa configuration (offres expirées
// comprises) et aux configs équivalentes disponibles en même temps.
export function buildDealInsights(available: Product[], all: Product[]) {
  const context = buildDealContext(available, all);
  return new Map(available.map((product) => [product.partNumber, getDealInsights(product, context)]));
}

export function buildFamilyGroups(args: {
  available: Product[];
  expired: Product[];
  filters: CatalogFilterState;
  dealInsights: Map<string, DealInsights>;
}): FamilyGroup[] {
  const { filters, dealInsights } = args;
  const matches = (product: Product) =>
    product.category === filters.category && matchesFacets(product, filters);
  const available = args.available.filter(matches);
  const inStock = new Set(available.map(getConfigKey));
  // Une configuration en stock dans un coloris n'est pas expirée dans les autres.
  const expired = filters.includeExpired
    ? args.expired.filter((product) => matches(product) && !inStock.has(getConfigKey(product)))
    : [];
  const availableByLine = groupByProductLine(available);
  const expiredByLine = groupByProductLine(expired);

  return Array.from(new Set([...availableByLine.keys(), ...expiredByLine.keys()]))
    .sort(compareProductLines)
    .map((productLine) => {
      const inLine = availableByLine.get(productLine) ?? [];
      const goneFromLine = expiredByLine.get(productLine) ?? [];
      return {
        productLine,
        label: (inLine[0] ?? goneFromLine[0]).productLineLabel,
        available: sortGroups(groupByConfig(inLine), filters.sort, dealInsights),
        expired: sortGroups(groupExpiredByConfig(goneFromLine), filters.sort, dealInsights),
      };
    });
}

export function buildTopPicks(args: {
  available: Product[];
  category: Category;
  dealInsights: Map<string, DealInsights>;
  limit?: number;
}) {
  const byLine = groupByProductLine(
    args.available.filter((product) => product.category === args.category)
  );

  return Array.from(byLine.entries())
    .sort(([a], [b]) => compareProductLines(a, b))
    .flatMap(([, lineProducts]) => {
      const top = pickTop(lineProducts, args.dealInsights);
      const insights = top ? args.dealInsights.get(top.partNumber) : undefined;
      return top && insights ? [{ product: top, insights }] : [];
    })
    .slice(0, args.limit ?? 6);
}

export function buildCatalogStats(available: Product[], category: Category): CatalogStatsSummary {
  const inCategory = available.filter((product) => product.category === category);

  return {
    available: inCategory.length,
    newToday: inCategory.filter((product) => product.isNew).length,
    priceDrops: inCategory.filter((product) => product.priceTrend === "down").length,
    favoritesAvailable: inCategory.filter((product) => product.isFavorite).length,
  };
}
