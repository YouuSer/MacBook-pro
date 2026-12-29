import { buildDealContext, getDealInsights } from "./deal-score";
import { buildMachineKey, getProductMachineKey, type NewPrice } from "./new-prices";
import { getAdvice, getAnswer, getRestockStats, type Advice, type RestockStats } from "./restock";
import type { PriceHistoryPeriod } from "./tracking";
import type { Product } from "./types";
import { getVerdict, isDiscouraged } from "./verdict";
import { RANKING, WATCHLIST, type RankedMac } from "./watchlist";

export interface MyMacPick {
  key: string;
  mac: RankedMac;
  stats: RestockStats | null;
  advice: Advice;
  isAvailable: boolean;
  // Offre en stock la moins chère, sinon la dernière vue : sert au lien et à la photo.
  product: Product | null;
  newOffer: { label: string; offer: NewPrice } | null;
}

function pickRepresentative(products: Product[]) {
  return [...products].sort(
    (a, b) => b.lastSeen.localeCompare(a.lastSeen) || a.currentPrice - b.currentPrice
  )[0] ?? null;
}

export function buildMyMacView(args: {
  products: Product[];
  history: PriceHistoryPeriod[];
  newPrices: NewPrice[];
  lastScrapedAt: string | null;
  now: number;
}) {
  const { products, history, newPrices, lastScrapedAt, now } = args;
  const available = products.filter((product) => product.lastSeen === lastScrapedAt);
  const context = buildDealContext(available, products);

  const picks = RANKING.flatMap((mac): MyMacPick[] => {
    const key = buildMachineKey({ ...mac, productLine: "macbookpro", screenSize: "14", nano: mac.nano ?? false });

    if (!key) {
      return [];
    }

    const matches = products.filter((product) => getProductMachineKey(product) === key);
    const partNumbers = new Set(matches.map((product) => product.partNumber));
    const product = pickRepresentative(matches);
    const isAvailable = matches.some((match) => match.lastSeen === lastScrapedAt);
    const stats = getRestockStats(history.filter((row) => partNumbers.has(row.partNumber)), isAvailable, now);
    const verdict = product
      ? getVerdict(product, newPrices, getDealInsights(product, context).configMedianPrice)
      : null;
    const sameNew = verdict?.newOffers[0];

    return [{
      key,
      mac,
      stats,
      isAvailable,
      product,
      advice: getAdvice({
        stats,
        isAvailable,
        maxPrice: WATCHLIST.maxPrice,
        discouraged: verdict && isDiscouraged(verdict) ? verdict.reason : null,
      }),
      newOffer: sameNew
        ? { label: "Le même neuf", offer: sameNew }
        : verdict?.successor
          ? { label: `${verdict.successor.chip} neuf`, offer: verdict.successor.offer }
          : null,
    }];
  });

  return { picks, answer: getAnswer(picks) };
}
