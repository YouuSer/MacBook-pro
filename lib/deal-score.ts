import { hasNanoTexture } from "./favorites";
import { normalizeAppleText, normalizeScreenSize } from "./product-catalog";
import { normalizeFilterTextValue } from "./product-filters";
import type { Product } from "./types";

// Score « meilleure affaire » : qualité du prix, quelle que soit la puissance de la machine.
// 50 = prix normal. Le signal principal est l'écart avec le prix habituel de la même configuration.
const DEAL_WEIGHT_HISTORY = 0.6;
const DEAL_WEIGHT_EQUIVALENTS = 0.2;
const DEAL_WEIGHT_DISCOUNT = 0.2;

// Écart de prix (en %) qui vaut la note maximale : une baisse de 1 % reste ainsi anecdotique.
const FULL_SCORE_PRICE_GAP_PERCENT = 8;
// Remise forfaitaire d'Apple sur le reconditionné : elle est neutre, seul l'écart avec elle compte.
const STANDARD_DISCOUNT_PERCENT = 15;
const FULL_SCORE_EXTRA_DISCOUNT_PERCENT = 10;

// En dessous de ce score, la meilleure offre d'une famille n'est pas mise en avant.
export const NOTABLE_DEAL_SCORE = 55;

const NEUTRAL_SCORE = 50;
const PRICE_EPSILON = 0.5;

export interface DealInsights {
  dealScore: number;
  reasons: string[];
  configLowestPrice: number | null;
  configMedianPrice: number | null;
}

export interface DealContext {
  pricesByConfig: Map<string, number[]>;
  availableByConfig: Map<string, Product[]>;
}

function formatEuros(value: number) {
  return `${Math.round(value).toLocaleString("fr-FR")} €`;
}

function getMedian(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function pushReason(reasons: string[], reason: string) {
  if (!reasons.includes(reason) && reasons.length < 3) {
    reasons.push(reason);
  }
}

// Même machine, couleur ignorée. Les cœurs et l'écran nano-texturé changent le prix : ils comptent.
// Les écrans n'ont pas de specs structurées, leur titre distingue modèle, verre et support.
export function getConfigKey(product: Product) {
  return [
    product.productLine,
    normalizeFilterTextValue(product.chip),
    product.cpuCores,
    product.gpuCores,
    normalizeFilterTextValue(product.memory),
    normalizeFilterTextValue(product.storage),
    normalizeScreenSize(product.screenSize),
    product.releaseYear.match(/\d{4}/)?.[0] ?? "",
    hasNanoTexture(product.title) ? "NANO" : "STANDARD",
    product.productLine === "display" ? normalizeAppleText(product.title).toLowerCase() : "",
  ].join("|");
}

export function buildDealContext(available: Product[], all: Product[]): DealContext {
  const pricesByConfig = new Map<string, number[]>();
  const availableByConfig = new Map<string, Product[]>();

  for (const product of all) {
    const key = getConfigKey(product);
    const prices = product.priceSeries.length > 0 ? product.priceSeries : [product.currentPrice];
    pricesByConfig.set(key, [...(pricesByConfig.get(key) ?? []), ...prices]);
  }

  for (const product of available) {
    const key = getConfigKey(product);
    availableByConfig.set(key, [...(availableByConfig.get(key) ?? []), product]);
  }

  return { pricesByConfig, availableByConfig };
}

function clampScore(score: number) {
  return Math.min(Math.max(score, 0), 100);
}

// Écart relatif avec un prix de référence : 50 au même prix, 100 si nettement moins cher.
function getPriceGapScore(price: number, reference: number) {
  if (reference <= 0) {
    return NEUTRAL_SCORE;
  }

  const gapPercent = ((reference - price) / reference) * 100;
  return clampScore(NEUTRAL_SCORE + (gapPercent / FULL_SCORE_PRICE_GAP_PERCENT) * 50);
}

function hasKnownDiscount(product: Product) {
  return product.savingsPercent >= 1 && product.originalPrice > product.currentPrice;
}

// Apple ne donne pas toujours le prix neuf : son absence ne dit rien de l'offre, elle est neutre.
function getDiscountScore(product: Product): number {
  if (!hasKnownDiscount(product)) {
    return NEUTRAL_SCORE;
  }

  const extraPercent = product.savingsPercent - STANDARD_DISCOUNT_PERCENT;
  return clampScore(NEUTRAL_SCORE + (extraPercent / FULL_SCORE_EXTRA_DISCOUNT_PERCENT) * 50);
}

export function getDealInsights(product: Product, context: DealContext): DealInsights {
  const configKey = getConfigKey(product);
  const history = context.pricesByConfig.get(configKey) ?? [product.currentPrice];
  const equivalents = context.availableByConfig.get(configKey) ?? [product];
  const lowest = Math.min(...history);
  const median = getMedian(history);
  const hasHistory = history.length >= 2 && Math.max(...history) - lowest >= PRICE_EPSILON;

  const highestPeerPrice = Math.max(...equivalents.map((peer) => peer.currentPrice));

  const dealScore =
    getPriceGapScore(product.currentPrice, median) * DEAL_WEIGHT_HISTORY +
    getPriceGapScore(product.currentPrice, highestPeerPrice) * DEAL_WEIGHT_EQUIVALENTS +
    getDiscountScore(product) * DEAL_WEIGHT_DISCOUNT;

  const reasons: string[] = [];

  if (hasHistory && product.currentPrice <= lowest + PRICE_EPSILON) {
    pushReason(reasons, "plus bas prix vu pour cette config");
  } else if (hasHistory && median - product.currentPrice >= 20) {
    pushReason(reasons, `${formatEuros(median - product.currentPrice)} sous son prix habituel`);
  }

  const pricierPeers = equivalents.filter(
    (peer) => peer.currentPrice > product.currentPrice + PRICE_EPSILON
  ).length;
  if (equivalents.length >= 2 && pricierPeers === equivalents.length - 1) {
    pushReason(reasons, `la moins chère des ${equivalents.length} configs équivalentes`);
  }

  // Prix catalogue Apple, pas le meilleur prix neuf du marché : le libellé doit le dire.
  if (hasKnownDiscount(product)) {
    pushReason(reasons, `−${Math.round(product.savingsPercent)} % vs prix neuf Apple`);
  }

  return {
    dealScore,
    reasons,
    configLowestPrice: hasHistory ? lowest : null,
    configMedianPrice: hasHistory ? median : null,
  };
}
