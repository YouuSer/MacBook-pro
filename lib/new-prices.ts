import {
  formatScreenSize,
  getProductLineLabel,
  normalizeAppleText,
  normalizeScreenSize,
  parseChip,
  parseCoreCounts,
} from "./product-catalog";
import { normalizeFilterTextValue } from "./product-filters";
import type { PriceHistoryEntry, Product } from "./types";

// Ordre de confiance : à prix égal, le premier vendeur l'emporte.
export const RETAILERS = ["Fnac", "Darty", "Boulanger", "Amazon"] as const;
export const NEW_PRICE_SELLERS = ["Apple", ...RETAILERS] as const;
export type NewPriceSeller = (typeof NEW_PRICE_SELLERS)[number];

// Apple est relevé automatiquement ; les revendeurs sont saisis à la main et changent vite.
const MAX_AGE_HOURS = { apple: 48, retailer: 7 * 24 };

const NEW_PRICE_LINES = ["macbookair", "macbookpro", "macbookneo", "imac", "macmini", "macstudio"];

export interface MachineSpec {
  productLine: string;
  chip: string;
  cpuCores: string;
  gpuCores: string;
  memory: string;
  storage: string;
  screenSize: string;
  nano: boolean;
}

export interface NewPrice {
  id: number;
  configKey: string;
  label: string;
  seller: string;
  price: number;
  url: string | null;
  checkedAt: string;
  // Périodes à prix constant, de la plus ancienne à la plus récente.
  history?: PriceHistoryEntry[];
}

function isNano(text: string) {
  return /nano.?textur/i.test(text);
}

// Clé commune au neuf et au reconditionné : couleur et année ignorées, le neuf ne donne pas l'année.
export function buildMachineKey(spec: MachineSpec): string | null {
  if (!NEW_PRICE_LINES.includes(spec.productLine) || !spec.storage) {
    return null;
  }

  // Le MacBook Neo n'existe qu'en une puce et une mémoire, absentes de sa fiche neuve.
  const isNeo = spec.productLine === "macbookneo";

  if (!isNeo && (!spec.chip || !spec.memory)) {
    return null;
  }

  return [
    spec.productLine,
    isNeo ? "" : spec.chip.toUpperCase(),
    isNeo ? "" : spec.cpuCores,
    isNeo ? "" : spec.gpuCores,
    isNeo ? "" : normalizeFilterTextValue(spec.memory).replace(/\s/g, ""),
    normalizeFilterTextValue(spec.storage).replace(/\s/g, ""),
    isNeo ? "" : normalizeScreenSize(spec.screenSize),
    spec.nano ? "NANO" : "STANDARD",
  ].join("|");
}

export function parseMachineKey(key: string): MachineSpec | null {
  const parts = key.split("|");

  if (parts.length !== 8) {
    return null;
  }

  const [productLine, chip, cpuCores, gpuCores, memory, storage, screenSize, glass] = parts;
  const spec = {
    productLine,
    chip: chip ? parseChip(chip) ?? "" : "",
    cpuCores,
    gpuCores,
    memory,
    storage,
    screenSize,
    nano: glass === "NANO",
  };

  // Aller-retour strict : une clé mal formée ne correspondrait jamais à une offre.
  return buildMachineKey(spec) === key ? spec : null;
}

export function getProductMachineKey(product: Product) {
  return buildMachineKey({ ...product, nano: isNano(product.title) });
}

function toCapacity(amount: string, unit: string) {
  return `${amount}${unit.toLowerCase() === "to" ? "TB" : "GB"}`;
}

// Lit le nom d'une fiche Apple (« 32 Go de mémoire, 1 To de stockage ») ou son URL (« 32-go-mémoire-1to-stockage »).
export function parseNewMacSpec(productLine: string, text: string): MachineSpec {
  const normalized = normalizeAppleText(text.replace(/[-\u2010\u2011,]/g, " "));
  const memory = normalized.match(/(\d+)\s?(go)\s(?:de\s)?mémoire/i);
  const storage =
    normalized.match(/(\d+)\s?(go|to)\s(?:de\s)?stockage/i) ??
    (productLine === "macbookneo" ? normalized.match(/(\d+)\s?(go|to)\b/i) : null);

  return {
    productLine,
    chip: parseChip(normalized) ?? "",
    ...parseCoreCounts(normalized),
    memory: memory ? toCapacity(memory[1], memory[2]) : "",
    storage: storage ? toCapacity(storage[1], storage[2]) : "",
    screenSize: normalized.match(/(\d+)\spouces/i)?.[1] ?? "",
    nano: isNano(normalized),
  };
}

function formatCapacity(value: string) {
  return value.replace(/GB$/, " Go").replace(/TB$/, " To");
}

export function describeMachine(spec: MachineSpec) {
  return [
    [getProductLineLabel(spec.productLine), formatScreenSize(spec.screenSize), spec.chip]
      .filter(Boolean)
      .join(" "),
    spec.cpuCores && spec.gpuCores ? `CPU ${spec.cpuCores} / GPU ${spec.gpuCores}` : "",
    formatCapacity(spec.memory),
    formatCapacity(spec.storage),
    spec.nano ? "nano-texturé" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export function isFreshNewPrice(price: Pick<NewPrice, "seller" | "checkedAt">, now: number) {
  const maxAge = price.seller === "Apple" ? MAX_AGE_HOURS.apple : MAX_AGE_HOURS.retailer;
  return now - new Date(price.checkedAt).getTime() <= maxAge * 60 * 60 * 1000;
}

export function parseRetailerPriceInput(value: unknown) {
  const payload = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const spec = typeof payload.configKey === "string" ? parseMachineKey(payload.configKey) : null;
  const price = Number(payload.price);
  const url = typeof payload.url === "string" ? payload.url.trim() : "";

  if (!spec) {
    throw new Error("Configuration inconnue.");
  }

  if (!(RETAILERS as readonly unknown[]).includes(payload.seller)) {
    throw new Error("Vendeur inconnu.");
  }

  if (!Number.isFinite(price) || price < 100 || price > 20000) {
    throw new Error("Le prix doit être compris entre 100 et 20 000 €.");
  }

  if (url && !/^https:\/\/\S+$/.test(url)) {
    throw new Error("Le lien doit commencer par https://.");
  }

  return {
    configKey: payload.configKey as string,
    label: describeMachine(spec),
    seller: payload.seller as string,
    price,
    url: url || null,
  };
}
