import {
  CATEGORIES,
  getCategoryForProductLine,
  type Category,
  compareProductLines,
  normalizeProductLine,
  normalizeScreenSize,
  type ProductLine,
} from "./product-catalog";

export interface ProductFilterValues {
  categories: Category[];
  productLines: ProductLine[];
  chips: string[];
  memories: string[];
  storages: string[];
  screenSizes: string[];
  maxPrice: number | null;
}

export interface ProductFilterMatchable {
  productLine: ProductLine;
  chip: string;
  memory: string;
  storage: string;
  screenSize: string;
}

export interface ProductFilterOptions {
  categories: Category[];
  productLines: ProductLine[];
  chips: string[];
  memories: string[];
  storages: string[];
  screenSizes: string[];
}

function unique<T>(values: T[]) {
  return Array.from(new Set(values));
}

export function createEmptyProductFilters(): ProductFilterValues {
  return {
    categories: [],
    productLines: [],
    chips: [],
    memories: [],
    storages: [],
    screenSizes: [],
    maxPrice: null,
  };
}

// Accepte « 2 500 € » comme « 2500 ». Une saisie vide ou invalide signifie « pas de limite ».
export function parseMaxPrice(value: unknown): number | null {
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value : "";
  const amount = Number(text.replace(/[\s€]/g, "").replace(",", "."));
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export function isWithinBudget(price: number, maxPrice: number | null) {
  return maxPrice === null || price <= maxPrice;
}

export function normalizeFilterTextValue(value: string): string {
  return value.trim().toUpperCase();
}

export function toCapacityValue(value: string): number {
  const normalized = normalizeFilterTextValue(value).replace(",", ".");
  const match = normalized.match(/(\d+(?:\.\d+)?)\s*(TB|GB|GO)/);

  if (match) {
    const amount = parseFloat(match[1]);
    return match[2] === "TB" ? amount * 1024 : amount;
  }

  const fallback = normalized.match(/(\d+(?:\.\d+)?)/);
  return fallback ? parseFloat(fallback[1]) : Number.POSITIVE_INFINITY;
}

export function sortSpecValues(values: string[]): string[] {
  return [...values].sort((a, b) => {
    const aCapacity = toCapacityValue(a);
    const bCapacity = toCapacityValue(b);

    if (
      Number.isFinite(aCapacity) &&
      Number.isFinite(bCapacity) &&
      aCapacity !== bCapacity
    ) {
      return aCapacity - bCapacity;
    }

    return a.localeCompare(b, "fr", { numeric: true });
  });
}

export function getSortableCapacityValue(value: string): number {
  const parsed = toCapacityValue(normalizeFilterTextValue(value));
  return Number.isFinite(parsed) ? parsed : -1;
}

function normalizeTextArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return unique(
    value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => normalizeFilterTextValue(entry))
      .filter(Boolean)
  );
}

export function normalizeProductFilters(
  value: Partial<ProductFilterValues> | null | undefined
): ProductFilterValues {
  const filters = value ?? {};

  return {
    categories: unique(
      (Array.isArray(filters.categories) ? filters.categories : []).filter(
        (entry): entry is Category => (CATEGORIES as readonly string[]).includes(entry)
      )
    ),
    productLines: unique(
      (Array.isArray(filters.productLines) ? filters.productLines : [])
        .map((entry) => normalizeProductLine(entry))
        .filter((entry): entry is ProductLine => entry !== null)
    ),
    chips: normalizeTextArray(filters.chips),
    memories: normalizeTextArray(filters.memories),
    storages: normalizeTextArray(filters.storages),
    screenSizes: unique(
      (Array.isArray(filters.screenSizes) ? filters.screenSizes : [])
        .filter((entry): entry is string => typeof entry === "string")
        .map((entry) => normalizeScreenSize(entry))
        .filter(Boolean)
    ),
    maxPrice: parseMaxPrice(filters.maxPrice),
  };
}

export function matchesProductFilters(
  product: ProductFilterMatchable,
  filters: ProductFilterValues
): boolean {
  const productLine = normalizeProductLine(product.productLine) ?? product.productLine;

  if (
    filters.categories.length > 0 &&
    !filters.categories.includes(getCategoryForProductLine(productLine))
  ) {
    return false;
  }

  if (
    filters.productLines.length > 0 &&
    !filters.productLines.includes(productLine)
  ) {
    return false;
  }

  if (
    filters.chips.length > 0 &&
    !filters.chips.includes(normalizeFilterTextValue(product.chip))
  ) {
    return false;
  }

  if (
    filters.memories.length > 0 &&
    !filters.memories.includes(normalizeFilterTextValue(product.memory))
  ) {
    return false;
  }

  if (
    filters.storages.length > 0 &&
    !filters.storages.includes(normalizeFilterTextValue(product.storage))
  ) {
    return false;
  }

  if (
    filters.screenSizes.length > 0 &&
    !filters.screenSizes.includes(normalizeScreenSize(product.screenSize))
  ) {
    return false;
  }

  return true;
}

export function getProductFilterOptions(
  products: ProductFilterMatchable[]
): ProductFilterOptions {
  const productLines = unique(products.map((product) => product.productLine));

  return {
    categories: CATEGORIES.filter((category) =>
      productLines.some((line) => getCategoryForProductLine(line) === category)
    ),
    productLines: unique(products.map((product) => product.productLine)).sort(compareProductLines),
    chips: unique(
      products
        .map((product) => normalizeFilterTextValue(product.chip))
        .filter(Boolean)
    ).sort((a, b) => a.localeCompare(b, "fr", { numeric: true })),
    memories: sortSpecValues(
      unique(
        products
          .map((product) => normalizeFilterTextValue(product.memory))
          .filter(Boolean)
      )
    ),
    storages: sortSpecValues(
      unique(
        products
          .map((product) => normalizeFilterTextValue(product.storage))
          .filter(Boolean)
      )
    ),
    screenSizes: unique(
      products
        .map((product) => normalizeScreenSize(product.screenSize))
        .filter(Boolean)
    ).sort((a, b) => Number(a) - Number(b)),
  };
}
