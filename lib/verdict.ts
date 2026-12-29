import {
  getProductMachineKey,
  NEW_PRICE_SELLERS,
  parseMachineKey,
  type MachineSpec,
  type NewPrice,
} from "./new-prices";
import { toCapacityValue } from "./product-filters";
import type { Product } from "./types";

export type VerdictKind = "good" | "fair" | "compare" | "wait" | "take-new";

export interface SuccessorOffer {
  offer: NewPrice;
  chip: string;
  extraPrice: number;
}

export interface Verdict {
  kind: VerdictKind;
  label: string;
  reason: string;
  // Même machine neuve, du moins cher au plus cher.
  newOffers: NewPrice[];
  successor: SuccessorOffer | null;
}

// Écart minimal avec le neuf pour que le reconditionné garde un intérêt.
const MIN_GAP_PERCENT = 5;
const GOOD_GAP_PERCENT = 10;
// Apple remet 15 % à tout son reconditionné et les revendeurs vendent souvent sous le prix Apple :
// sans prix revendeur, seule une remise nettement supérieure prouve une bonne affaire.
const GOOD_GAP_VS_APPLE_ONLY_PERCENT = 20;
// Chaque génération d'avance justifie de payer un peu plus pour le neuf.
const GAP_PERCENT_PER_GENERATION = 5;
const ABOVE_USUAL_PERCENT = 3;
// Au-delà, la génération suivante n'est plus une alternative au même budget.
const MAX_SUCCESSOR_EXTRA_PERCENT = 35;

const LABELS: Record<VerdictKind, string> = {
  good: "Bonne affaire",
  fair: "À toi de voir",
  compare: "À comparer",
  wait: "Attends",
  "take-new": "Prends le neuf",
};

function euros(value: number) {
  return `${Math.round(value).toLocaleString("fr-FR")} €`;
}

function gapPercent(price: number, reference: number) {
  return ((reference - price) / reference) * 100;
}

function parseChipTier(chip: string) {
  const match = chip.match(/^M(\d+)(?: (Pro|Max|Ultra))?$/i);
  return match ? { generation: Number(match[1]), tier: (match[2] ?? "").toLowerCase() } : null;
}

function getGenerationLead(owned: MachineSpec, candidate: MachineSpec) {
  const from = parseChipTier(owned.chip);
  const to = parseChipTier(candidate.chip);
  return from && to && from.tier === to.tier ? to.generation - from.generation : 0;
}

function sortOffers(offers: NewPrice[]) {
  const rank = (offer: NewPrice) => (NEW_PRICE_SELLERS as readonly string[]).indexOf(offer.seller);
  return [...offers].sort((a, b) => a.price - b.price || rank(a) - rank(b));
}

function findSuccessor(product: Product, spec: MachineSpec, newPrices: NewPrice[]) {
  const candidates = newPrices.flatMap((offer) => {
    const candidate = parseMachineKey(offer.configKey);

    if (
      !candidate ||
      candidate.productLine !== spec.productLine ||
      candidate.screenSize !== spec.screenSize ||
      candidate.nano !== spec.nano ||
      toCapacityValue(candidate.memory) < toCapacityValue(spec.memory) ||
      toCapacityValue(candidate.storage) < toCapacityValue(spec.storage)
    ) {
      return [];
    }

    const lead = getGenerationLead(spec, candidate);
    return lead > 0 ? [{ offer, chip: candidate.chip, lead }] : [];
  });

  if (candidates.length === 0) {
    return null;
  }

  const [cheapest] = sortOffers(candidates.map(({ offer }) => offer));
  const { chip, lead } = candidates.find(({ offer }) => offer === cheapest)!;
  const extraPrice = cheapest.price - product.currentPrice;

  return extraPrice <= (product.currentPrice * MAX_SUCCESSOR_EXTRA_PERCENT) / 100
    ? { offer: cheapest, chip, lead, extraPrice }
    : null;
}

function compareWithNew(price: number, best: NewPrice): [VerdictKind, string] {
  const saved = best.price - price;

  if (saved <= 0) {
    return ["take-new", `Le neuf n'est pas plus cher chez ${best.seller}.`];
  }

  return gapPercent(price, best.price) < MIN_GAP_PERCENT
    ? ["take-new", `Seulement ${euros(saved)} de plus pour du neuf chez ${best.seller}.`]
    : ["fair", `${euros(saved)} de moins que le neuf chez ${best.seller}.`];
}

// newPrices ne doit contenir que des prix encore récents. usualPrice est null sans historique utile.
export function getVerdict(
  product: Product,
  newPrices: NewPrice[],
  usualPrice: number | null
): Verdict | null {
  const key = getProductMachineKey(product);
  const spec = key ? parseMachineKey(key) : null;

  if (!spec) {
    return null;
  }

  const price = product.currentPrice;
  const newOffers = sortOffers(newPrices.filter((offer) => offer.configKey === key));
  const successor = findSuccessor(product, spec, newPrices);
  const build = (kind: VerdictKind, reason: string): Verdict => ({
    kind,
    label: LABELS[kind],
    reason,
    newOffers,
    successor: successor && { offer: successor.offer, chip: successor.chip, extraPrice: successor.extraPrice },
  });

  const best = newOffers[0];
  const comparison = best ? compareWithNew(price, best) : null;

  if (comparison?.[0] === "take-new") {
    return build(...comparison);
  }

  if (
    successor &&
    gapPercent(price, successor.offer.price) <
      MIN_GAP_PERCENT + GAP_PERCENT_PER_GENERATION * successor.lead
  ) {
    return build(
      "take-new",
      successor.extraPrice <= 0
        ? `Le ${successor.chip} neuf n'est pas plus cher.`
        : `${euros(successor.extraPrice)} de plus pour un ${successor.chip} neuf, ${successor.lead} génération${successor.lead > 1 ? "s" : ""} d'avance.`
    );
  }

  if (usualPrice !== null && price > usualPrice * (1 + ABOVE_USUAL_PERCENT / 100)) {
    return build("wait", `D'habitude autour de ${euros(usualPrice)}.`);
  }

  if (!best || !comparison) {
    return successor ? build("compare", "Pas de prix neuf récent pour cette config.") : null;
  }

  const gap = gapPercent(price, best.price);
  const hasRetailer = newOffers.some((offer) => offer.seller !== "Apple");

  if (gap >= (hasRetailer ? GOOD_GAP_PERCENT : GOOD_GAP_VS_APPLE_ONLY_PERCENT)) {
    return build("good", comparison[1]);
  }

  return hasRetailer
    ? build(...comparison)
    : build("compare", `${Math.round(gap)} % sous le prix Apple, revendeurs non vérifiés.`);
}

// Une offre déconseillée ne doit jamais être mise en avant.
export function isDiscouraged(verdict: Verdict | null | undefined) {
  return verdict?.kind === "take-new" || verdict?.kind === "wait";
}
