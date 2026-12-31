import { describe, expect, it } from "vitest";
import {
  buildDealContext,
  getConfigKey,
  getDealInsights,
  NOTABLE_DEAL_SCORE,
} from "../lib/deal-score";
import {
  getProductFilterOptions,
  matchesProductFilters,
  normalizeProductFilters,
} from "../lib/product-filters";
import {
  buildFacetOptions,
  createDefaultFilterState,
  matchesQuery,
  parseFilterState,
  serializeFilterState,
} from "../lib/catalog-filters";
import { buildCatalogStats, buildDealInsights, buildFamilyGroups, buildNewArrivals, pickTop } from "../lib/catalog-view";
import { matchesFavoriteConfig } from "../lib/favorites";
import {
  getCategoryForProductLine,
  getProductLineFromTitle,
  getProductLineLabel,
  parseChip,
  resolveCategory,
} from "../lib/product-catalog";
import { hasValidCronSecret } from "../lib/scrape-auth";
import { parseBootstrapTiles } from "../lib/scraper";
import type { AppleRefurbTile, Product } from "../lib/types";

describe("product classification", () => {
  it.each([
    ["Mac mini reconditionné avec puce Apple M4, CPU 10 cœurs, GPU 10 cœurs", "macmini"],
    ["MacBook Neo reconditionné avec puce Apple A18 Pro - Argent", "macbookneo"],
    ["iMac 24 pouces reconditionné avec puce Apple M4", "imac"],
    ["iPhone 16 Pro Max 256 Go reconditionné - Titane noir (déverrouillé)", "iphone16promax"],
    ["HomePod reconditionné (2ᵉ génération) - Minuit", "homepod"],
    ["Apple TV 4K reconditionnée", "appletv4k"],
  ])("classifies %s", (title, expected) => {
    expect(getProductLineFromTitle(title)).toBe(expected);
  });

  it("maps families to categories and labels", () => {
    expect(getCategoryForProductLine("iphone16plus")).toBe("iphone");
    expect(getCategoryForProductLine("macmini")).toBe("mac");
    expect(getProductLineLabel("iphone16promax")).toBe("iPhone 16 Pro Max");
  });

  it("parses A-series and Max chips", () => {
    expect(parseChip("MacBook Neo avec puce Apple A18 Pro")).toBe("A18 Pro");
    expect(parseChip("MacBook Pro avec puce Apple M4 Max")).toBe("M4 Max");
  });
});

describe("bootstrap parsing", () => {
  it("handles empty categories and uses Apple model labels", () => {
    expect(parseBootstrapTiles("homepod", { tiles: null, dimensions: null })).toEqual([]);

    const tile = {
      title: "iPhone 16 128 Go reconditionné - Noir (déverrouillé)",
      partNumber: "FXXX1ZD/A",
      productDetailsUrl: "/fr/shop/product/FXXX1ZD/A",
      price: {
        currentPrice: { amount: "839,00 €", raw_amount: "839.00" },
        previousPrice: { amount: null, raw_amount: "969.00", previousPrice: "" },
        originalProductAmount: 969,
        savings: "130,00 €",
        priceCurrency: "EUR",
      },
      image: { sources: [{ srcSet: "img.jpg", type: "image/jpeg" }], width: "", height: "", imageName: "", alt: "" },
      filters: { dimensions: { dimensionCapacity: "128gb", refurbClearModel: "iphone16", dimensionColor: "black" } },
    } as unknown as AppleRefurbTile;

    const [product] = parseBootstrapTiles("iphone", {
      tiles: [tile],
      dimensions: null,
      dictionaries: { dimensions: { refurbClearModel: { iphone16: { sortOrder: 0, text: "iPhone 16" } } } },
    });

    expect(product).toMatchObject({
      category: "iphone",
      productLine: "iphone16",
      productLineLabel: "iPhone 16",
      storage: "128gb",
      chip: "",
    });
  });
});

describe("iPad and accessories", () => {
  const makeTile = (title: string, dimensions: Record<string, string>) =>
    ({
      title,
      partNumber: title,
      productDetailsUrl: "/x",
      price: { currentPrice: { amount: "", raw_amount: "1219.00" } },
      image: { sources: [] },
      filters: { dimensions },
    }) as unknown as AppleRefurbTile;
  const parse = (category: "ipad" | "accessories" | "mac", title: string, dimensions: Record<string, string>) =>
    parseBootstrapTiles(category, { tiles: [makeTile(title, dimensions)], dimensions: null })[0];

  it("reads an iPad without a new price and takes its colour from the title", () => {
    const ipad = parse(
      "ipad",
      "iPad Pro 11 pouces (M4) Wi-Fi + Cellular 256 Go reconditionné avec verre standard - Noir sidéral",
      { refurbClearModel: "ipadpro_11", dimensionCapacity: "256gb", dimensionScreensize: "11inch" }
    );

    expect(ipad).toMatchObject({
      category: "ipad", productLine: "ipadpro11", chip: "M4", color: "spaceblack",
      currentPrice: 1219, originalPrice: 1219, savingsPercent: 0, savings: "",
    });
    expect(getProductLineLabel("ipadpro11")).toBe('iPad Pro 11"');
    expect(getProductLineLabel("ipadmini6")).toBe("iPad mini");
    expect(getProductLineLabel("ipad2017")).toBe("iPad");
  });

  it("files displays and unknown accessories under accessories, HomePods under their own tab", () => {
    expect(parse("mac", "Studio Display reconditionné", { refurbClearModel: "display" }).category).toBe("accessories");
    expect(parse("accessories", "HomePod reconditionné - Minuit", { refurbClearModel: "homepod" }).category).toBe("homepod");
    expect(parse("ipad", "Magic Keyboard pour iPad", { refurbClearModel: "ipadaccessories" }).category).toBe("accessories");
    // Une coque pour iPhone n'est pas un iPhone, et un accessoire ne doit pas déclencher une alerte Mac.
    const cover = parse("accessories", "Coque pour iPhone 16 reconditionnée", {});
    expect(cover.category).toBe("accessories");
    expect(getCategoryForProductLine(cover.productLine)).toBe("accessories");
  });

  it("moves displays saved under Mac before accessories existed", () => {
    expect(resolveCategory("mac", "display")).toBe("accessories");
    expect(resolveCategory("mac", "macmini")).toBe("mac");
  });

  it("keeps Wi-Fi and Cellular iPads apart", () => {
    const ipad = (network: string) =>
      makeProduct({ category: "ipad", productLine: "ipadpro11", title: `iPad Pro 11 pouces (M4) ${network} 256 Go reconditionné` });
    expect(getConfigKey(ipad("Wi-Fi"))).not.toBe(getConfigKey(ipad("Wi-Fi + Cellular")));
  });

  it("names iPads and displays readably", async () => {
    const { getShortTitle, getSpecLine } = await import("../lib/product-display");
    const blank = { chip: "", memory: "", storage: "", color: "", releaseYear: "" };
    const ipad = makeProduct({
      ...blank, category: "ipad", productLine: "ipadpro11", productLineLabel: 'iPad Pro 11"', chip: "M4", storage: "256gb",
      releaseYear: "2024", title: "iPad Pro 11 pouces (M4) Wi-Fi + Cellular 256 Go reconditionné avec verre nano-texturé - Argent",
    });
    const display = (title: string) =>
      makeProduct({ ...blank, category: "accessories", productLine: "display", productLineLabel: "Écrans", title });

    expect(getShortTitle(ipad)).toBe('iPad Pro 11" M4');
    expect(getSpecLine(ipad)).toBe("256 Go · Wi-Fi + Cellular · Verre nano-texturé · 2024");
    const old = display("Studio Display Apple reconditionné, verre standard, kit de montage VESA");
    expect([getShortTitle(old), getSpecLine(old)]).toEqual(["Studio Display", "Verre standard · Kit de montage VESA"]);
    const xdr = display("Studio Display XDR reconditionné – Verre standard – Kit de montage VESA");
    expect([getShortTitle(xdr), getSpecLine(xdr)]).toEqual(["Studio Display XDR", "Verre standard · Kit de montage VESA"]);
  });
});

function makeProduct(overrides: Partial<Product>): Product {
  return {
    partNumber: "X",
    title: "MacBook Pro",
    currentPrice: 1000,
    previousPrice: null,
    priceTrend: null,
    priceSeries: [],
    appearanceCount: 1,
    appearanceFirstSeen: "2026-01-01T00:00:00.000Z",
    appearanceLastSeen: "2026-01-01T00:00:00.000Z",
    originalPrice: 1200,
    savingsPercent: 16,
    savings: "",
    category: "mac",
    productLine: "macbookpro",
    productLineLabel: "MacBook Pro",
    chip: "M4",
    cpuCores: "",
    gpuCores: "",
    screenSize: "14inch",
    memory: "16gb",
    storage: "512gb",
    color: "silver",
    releaseYear: "2024",
    productUrl: "",
    imageUrl: "",
    firstSeen: "2026-01-01T00:00:00.000Z",
    lastSeen: "2026-01-01T00:00:00.000Z",
    isNew: false,
    isFavorite: false,
    favoriteId: null,
    ...overrides,
  };
}

describe("historical facets", () => {
  it("keeps chips that only exist on expired offers", () => {
    const products = [
      makeProduct({ partNumber: "A", chip: "M4" }),
      makeProduct({ partNumber: "B", chip: "M3 Pro" }),
      makeProduct({ partNumber: "C", chip: "M3 Pro" }),
      makeProduct({ partNumber: "D", category: "iphone", productLine: "iphone16", chip: "" }),
    ];
    const groups = buildFacetOptions({
      products,
      isAvailable: (product) => product.partNumber === "A",
      state: createDefaultFilterState("mac"),
      colorLabel: (color) => color,
    });
    const chips = groups.find((group) => group.key === "chips")!.options;

    expect(chips).toEqual([
      { value: "M3 Pro", label: "M3 Pro", available: 0, total: 2 },
      { value: "M4", label: "M4", available: 1, total: 1 },
    ]);
  });

  it("round-trips filter state through the URL", () => {
    const state = createDefaultFilterState("iphone");
    state.facets.storages = ["256GB"];
    state.includeExpired = true;
    state.query = "M4 Pro";

    expect(parseFilterState(serializeFilterState(state))).toEqual(state);
  });
});

describe("legacy favorites", () => {
  it("matches favorites created with the old air/pro keys", () => {
    const product = {
      title: "MacBook Pro 14 pouces avec puce Apple M5, CPU 10 cœurs, GPU 10 cœurs",
      partNumber: "P1",
      productLine: "macbookpro",
      chip: "M5",
      screenSize: "14inch",
      memory: "16gb",
      storage: "512gb",
      color: "spaceblack",
      releaseYear: "2025",
    };
    const legacyKey = "pro|M5|14|16GB|512GB|spaceblack|2025|10|10|STANDARD";

    expect(matchesFavoriteConfig(product, legacyKey)).toBe(true);
  });
});

describe("search", () => {
  const product = makeProduct({
    title: "MacBook Pro 14 pouces avec puce Apple M4 Pro, CPU 12 cœurs",
    chip: "M4 Pro",
    memory: "24gb",
  });

  it("matches every typed word, ignoring accents and capacity spacing", () => {
    expect(matchesQuery(product, "m4 pro 24 Go")).toBe(true);
    expect(matchesQuery(product, "coeurs")).toBe(true);
    expect(matchesQuery(product, "M4 Max")).toBe(false);
    expect(matchesQuery(product, "m4")).toBe(true);
    expect(matchesQuery(makeProduct({ chip: "M4", title: "MacBook Pro avec puce Apple M4" }), "M4 Pro")).toBe(false);
    expect(matchesQuery(product, "  ")).toBe(true);
  });
});

describe("catalog view", () => {
  const available = [
    makeProduct({ partNumber: "A", productLine: "macbookair", productLineLabel: "MacBook Air", isNew: true }),
    makeProduct({ partNumber: "B", priceTrend: "down", isFavorite: true }),
    makeProduct({ partNumber: "C", category: "iphone", productLine: "iphone16", productLineLabel: "iPhone 16" }),
  ];
  const expired = [makeProduct({ partNumber: "D", chip: "M3 Pro" })];

  it("groups by family in Apple order with expired offers apart", () => {
    const groups = buildFamilyGroups({
      available,
      expired,
      filters: { ...createDefaultFilterState("mac"), includeExpired: true },
      dealInsights: new Map(),
    });

    expect(groups.map((group) => [group.label, group.available.length, group.expired.length])).toEqual([
      ["MacBook Air", 1, 0],
      ["MacBook Pro", 1, 1],
    ]);
  });

  it("hides expired offers by default", () => {
    const filters = createDefaultFilterState("mac");
    const groups = buildFamilyGroups({ available, expired, filters, dealInsights: new Map() });

    expect(groups.flatMap((group) => group.expired)).toEqual([]);
  });

  it("shows one card per configuration, cheapest colour first", () => {
    const [group] = buildFamilyGroups({
      available: [
        makeProduct({ partNumber: "SILVER", color: "silver", currentPrice: 1100 }),
        makeProduct({ partNumber: "BLACK", color: "spaceblack", currentPrice: 1000 }),
        makeProduct({ partNumber: "BIG", storage: "1tb" }),
      ],
      expired: [
        makeProduct({ partNumber: "GONE", color: "midnight" }),
        makeProduct({ partNumber: "OLD", chip: "M3", currentPrice: 700, lastSeen: "2026-01-01T00:00:00.000Z" }),
        makeProduct({ partNumber: "RECENT", chip: "M3", color: "spaceblack", currentPrice: 900, lastSeen: "2026-02-01T00:00:00.000Z" }),
      ],
      filters: { ...createDefaultFilterState("mac"), includeExpired: true, sort: "price-asc" },
      dealInsights: new Map(),
    });

    expect(group.available.map(({ offers }) => offers.map((offer) => offer.partNumber))).toEqual([["BLACK", "SILVER"], ["BIG"]]);
    // Le coloris parti d'une configuration en stock n'est pas une offre expirée.
    expect(group.expired.map(({ lead, offers }) => [lead.partNumber, offers.length])).toEqual([["RECENT", 2]]);
  });

  it("keeps priced variants written only in the title apart", () => {
    const mini = (ethernet: string) =>
      makeProduct({ productLine: "macmini", title: `Mac mini reconditionné avec puce Apple M4 Pro, CPU 14 cœurs, GPU 20 cœurs et ${ethernet}` });
    const tv = (storage: string) =>
      makeProduct({ category: "appletv", productLine: "appletv4k", storage: "", title: `Apple TV 4K ${storage} reconditionnée (3ᵉ génération) Wi-Fi` });

    expect(getConfigKey(mini("Gigabit Ethernet"))).not.toBe(getConfigKey(mini("10 Gigabit Ethernet")));
    expect(getConfigKey(tv("64 Go"))).not.toBe(getConfigKey(tv("128 Go")));
  });

  it("lists new arrivals of every category, latest first", () => {
    const at = (hour: string) => ({ isNew: true, appearanceFirstSeen: `2026-01-02T${hour}:00:00.000Z` });
    const arrivals = buildNewArrivals([
      makeProduct({ partNumber: "OLD-COLOUR", color: "silver" }),
      makeProduct({ partNumber: "MORNING", color: "spaceblack", ...at("08") }),
      makeProduct({ partNumber: "PHONE", category: "iphone", productLine: "iphone16", ...at("12") }),
      makeProduct({ partNumber: "NOON", color: "midnight", ...at("11") }),
    ]);

    expect(arrivals.map(({ arrivedAt, offers }) => [arrivedAt.slice(11, 13), offers.map((offer) => offer.partNumber)])).toEqual([
      ["12", ["PHONE"]],
      ["11", ["NOON", "MORNING"]],
    ]);
  });

  it("summarises the active category", () => {
    expect(buildCatalogStats(available, "mac")).toEqual({
      available: 2,
      newToday: 1,
      priceDrops: 1,
      favoritesAvailable: 1,
    });
  });
});

describe("product display", () => {
  it("builds Apple-style short titles and spec lines", async () => {
    const { getShortTitle, getSpecLine } = await import("../lib/product-display");
    const mac = makeProduct({ chip: "M4 Pro", cpuCores: "12", gpuCores: "16", memory: "24gb", color: "spaceblack" });
    const iphone = makeProduct({
      category: "iphone",
      productLine: "iphone16pro",
      productLineLabel: "iPhone 16 Pro",
      chip: "",
      screenSize: "",
      memory: "",
      storage: "256gb",
      color: "deserttitanium",
    });

    expect(getShortTitle(mac)).toBe('MacBook Pro 14" M4 Pro');
    expect(getSpecLine(mac)).toBe("CPU 12 · GPU 16 · 24 Go · 512 Go · Noir sidéral");
    expect(getShortTitle(iphone)).toBe("iPhone 16 Pro");
    expect(getSpecLine(iphone)).toBe("256 Go · Titane sable");
  });
});

describe("deal score", () => {
  it("rewards the lowest price ever seen for a config over a big Apple discount", () => {
    const cheapNow = makeProduct({
      partNumber: "A",
      currentPrice: 1000,
      priceSeries: [1200, 1150, 1000],
      appearanceCount: 5,
      savingsPercent: 10,
    });
    const atUsualPrice = makeProduct({
      partNumber: "B",
      chip: "M4 Max",
      currentPrice: 3000,
      priceSeries: [2800, 3000],
      appearanceCount: 5,
      savingsPercent: 20,
    });
    const context = buildDealContext([cheapNow, atUsualPrice], [cheapNow, atUsualPrice]);
    const cheap = getDealInsights(cheapNow, context);
    const usual = getDealInsights(atUsualPrice, context);

    expect(cheap.dealScore).toBeGreaterThan(usual.dealScore);
    expect(cheap.reasons[0]).toBe("plus bas prix vu pour cette config");
    expect(cheap.configLowestPrice).toBe(1000);
  });

  it("uses expired offers of the same config as price history", () => {
    const expired = makeProduct({ partNumber: "OLD", currentPrice: 900, priceSeries: [900] });
    const current = makeProduct({ partNumber: "NEW", currentPrice: 1100, priceSeries: [1100] });
    const insights = getDealInsights(current, buildDealContext([current], [current, expired]));

    expect(insights.configLowestPrice).toBe(900);
    expect(insights.reasons).not.toContain("plus bas prix vu pour cette config");
  });

  it("flags the cheapest of equivalent configs available together", () => {
    const silver = makeProduct({ partNumber: "S", color: "silver", currentPrice: 1000 });
    const black = makeProduct({ partNumber: "K", color: "spaceblack", currentPrice: 1100 });
    const insights = getDealInsights(silver, buildDealContext([silver, black], [silver, black]));

    expect(insights.reasons).toContain("la moins chère des 2 configs équivalentes");
  });

  it("barely moves on a tiny price drop but rewards a real one", () => {
    const score = (currentPrice: number) => {
      const product = makeProduct({ partNumber: "P", currentPrice, priceSeries: [2000, 2000, currentPrice] });
      return getDealInsights(product, buildDealContext([product], [product])).dealScore;
    };

    expect(score(1980)).toBeLessThan(NOTABLE_DEAL_SCORE);
    expect(score(1800)).toBeGreaterThan(NOTABLE_DEAL_SCORE);
    expect(score(2200)).toBeLessThan(score(2000));
  });

  it("ignores rarity and treats an unknown new price as neutral", () => {
    const usual = makeProduct({ partNumber: "U", currentPrice: 2000, originalPrice: 2353, savingsPercent: 15, priceSeries: [2000], appearanceCount: 30 });
    const rare = { ...usual, partNumber: "R", appearanceCount: 1 };
    const unknown = { ...usual, partNumber: "N", originalPrice: 2000, savingsPercent: 0 };
    const score = (product: Product) => getDealInsights(product, buildDealContext([product], [product])).dealScore;

    expect(score(rare)).toBe(score(usual));
    expect(score(unknown)).toBe(score(usual));
    expect(score(usual)).toBeLessThan(NOTABLE_DEAL_SCORE);
  });

  it("compares colours together but not nano-texture, core counts or display models", () => {
    const base = makeProduct({ title: "MacBook Pro", chip: "M5 Pro", cpuCores: "15", gpuCores: "16" });
    const display = makeProduct({ productLine: "display", title: "Studio Display, verre standard" });

    expect(getConfigKey({ ...base, color: "silver" })).toBe(getConfigKey({ ...base, color: "spaceblack" }));
    expect(getConfigKey({ ...base, title: "MacBook Pro, écran nano-texturé" })).not.toBe(getConfigKey(base));
    expect(getConfigKey({ ...base, cpuCores: "18", gpuCores: "20" })).not.toBe(getConfigKey(base));
    expect(getConfigKey({ ...display, title: "Studio Display XDR, verre standard" })).not.toBe(getConfigKey(display));
  });

  it("only promotes a family top pick above the notable threshold", () => {
    const flat = makeProduct({ partNumber: "F", priceSeries: [1000, 1000], appearanceCount: 10, savingsPercent: 5 });
    const insights = buildDealInsights([flat], [flat]);

    expect(insights.get("F")!.dealScore).toBeLessThan(NOTABLE_DEAL_SCORE);
    expect(pickTop([flat], insights)).toBeNull();
  });
});

describe("alert category filter", () => {
  it("restricts rules to the selected categories", () => {
    const filters = normalizeProductFilters({ categories: ["mac"] });
    const base = { chip: "", memory: "", storage: "", screenSize: "" };

    expect(matchesProductFilters({ ...base, productLine: "macmini" }, filters)).toBe(true);
    expect(matchesProductFilters({ ...base, productLine: "iphone16pro" }, filters)).toBe(false);
    expect(matchesProductFilters({ ...base, productLine: "pro" }, filters)).toBe(true);
  });

  it("drops unknown categories and lists only categories present in DB", () => {
    expect(normalizeProductFilters({ categories: ["mac", "airpods" as never] }).categories).toEqual(["mac"]);
    const base = { chip: "", memory: "", storage: "", screenSize: "" };
    expect(
      getProductFilterOptions([
        { ...base, productLine: "homepod" },
        { ...base, productLine: "macbookair" },
      ]).categories
    ).toEqual(["mac", "homepod"]);
  });
});

describe("scrape authorization", () => {
  it("accepts only the exact bearer secret and fails closed", () => {
    expect(hasValidCronSecret("Bearer s3cret", "s3cret")).toBe(true);
    expect(hasValidCronSecret("Bearer nope", "s3cret")).toBe(false);
    expect(hasValidCronSecret(null, "s3cret")).toBe(false);
    expect(hasValidCronSecret("Bearer ", "")).toBe(false);
    expect(hasValidCronSecret("Bearer undefined", undefined)).toBe(false);
  });
});
