import { describe, expect, it } from "vitest";
import { extractConfigUrls, getLineForRun, parseConfigPage } from "../lib/apple-new-scraper";
import {
  buildMachineKey,
  isFreshNewPrice,
  parseMachineKey,
  parseNewMacSpec,
  parseRetailerPriceInput,
  type NewPrice,
} from "../lib/new-prices";
import type { Product } from "../lib/types";
import { getVerdict, isDiscouraged } from "../lib/verdict";

const M5_KEY = "macbookpro|M5|10|10|16GB|1TB|14|STANDARD";
const M6_KEY = "macbookpro|M6|12|12|16GB|1TB|14|STANDARD";

const m5 = {
  title: "MacBook Pro 14 pouces reconditionné avec puce Apple M5",
  category: "mac",
  productLine: "macbookpro",
  chip: "M5",
  cpuCores: "10",
  gpuCores: "10",
  memory: "16gb",
  storage: "1tb",
  screenSize: "14inch",
  currentPrice: 1849,
  originalPrice: 2179,
} as Product;

function offer(configKey: string, seller: string, price: number): NewPrice {
  return { id: price, configKey, label: "", seller, price, url: null, checkedAt: "2026-12-29T06:00:00.000Z" };
}

const kindFor = (prices: NewPrice[], usual: number | null = null, product = m5) =>
  getVerdict(product, prices, usual)?.kind;

describe("verdict", () => {
  it("recommends new when a retailer nearly matches the refurbished price", () => {
    const verdict = getVerdict(m5, [offer(M5_KEY, "Apple", 2179), offer(M5_KEY, "Fnac", 1899)], null)!;

    expect(verdict.kind).toBe("take-new");
    expect(verdict.reason).toContain("Fnac");
    expect(verdict.newOffers.map((entry) => entry.seller)).toEqual(["Fnac", "Apple"]);
    expect(isDiscouraged(verdict)).toBe(true);
    expect(kindFor([offer(M5_KEY, "Fnac", 1800)])).toBe("take-new");
  });

  it("grades the gap once a retailer price is known", () => {
    expect(kindFor([offer(M5_KEY, "Fnac", 2000)])).toBe("fair");
    expect(kindFor([offer(M5_KEY, "Fnac", 2100)])).toBe("good");
  });

  it("never calls Apple's flat 15% refurbished discount a good deal on its own", () => {
    expect(kindFor([offer(M5_KEY, "Apple", 2179)])).toBe("compare");
    expect(kindFor([offer(M5_KEY, "Apple", 2400)])).toBe("good");
  });

  it("recommends the next generation when it costs barely more", () => {
    expect(kindFor([offer(M6_KEY, "Amazon", 2049)])).toBe("take-new");
    expect(kindFor([offer(M6_KEY, "Apple", 2299)])).toBe("compare");
    expect(kindFor([offer(M6_KEY.replace("16GB", "8GB"), "Apple", 1900)])).toBeUndefined();
    expect(kindFor([offer(M6_KEY.replace("M6", "M6 PRO"), "Apple", 1900)])).toBeUndefined();
    expect(kindFor([offer(M6_KEY.replace("STANDARD", "NANO"), "Apple", 1900)])).toBeUndefined();
  });

  it("says to wait above the usual price, and stays silent without any reference", () => {
    expect(kindFor([offer(M5_KEY, "Fnac", 2300)], 1750)).toBe("wait");
    expect(kindFor([])).toBeUndefined();
    expect(kindFor([], null, { ...m5, category: "iphone", productLine: "iphone16", chip: "" })).toBeUndefined();
  });
});

describe("new Mac parsing", () => {
  it.each([
    ["macbookpro", "MacBook Pro, 14\u00a0pouces, puce M6, CPU 12\u00a0cœurs, GPU 12\u00a0cœurs, Noir\u00a0sidéral, Verre d’écran standard, 32\u00a0Go de mémoire, 1\u00a0To de stockage", "macbookpro|M6|12|12|32GB|1TB|14|STANDARD"],
    ["macbookpro", "14-pouces-space-black-verre-d’écran-nano‑texturé-puce-apple-m6-cpu-12-cœurs-gpu-12-cœurs-16-go-mémoire-1to-stockage", "macbookpro|M6|12|12|16GB|1TB|14|NANO"],
    ["macstudio", "puce-m5-ultra-cpu-30-cœurs-gpu-64-cœurs-96-go-mémoire-1to-stockage", "macstudio|M5 ULTRA|30|64|96GB|1TB||STANDARD"],
    ["macbookneo", "rose-poudré-512go", "macbookneo|||||512GB||STANDARD"],
  ])("reads %s from %s", (line, text, expected) => {
    const key = buildMachineKey(parseNewMacSpec(line, text));
    expect(key).toBe(expected);
    expect(buildMachineKey(parseMachineKey(key!)!)).toBe(key);
  });

  it("keeps one URL per configuration and reads the page price", () => {
    const line = getLineForRun(0);
    const path = (color: string) =>
      encodeURI(`/fr/shop/buy-mac/macbook-pro/14-pouces-${color}-verre-d’écran-standard-puce-apple-m6-cpu-12-cœurs-gpu-12-cœurs-16-go-mémoire-1to-stockage`);
    const urls = extractConfigUrls(line, `<a href="${path("silver")}"></a><a href="${path("space-black")}\n"></a>`);

    expect(urls).toEqual([`https://www.apple.com${path("silver")}`]);

    const page = `<script type="application/ld+json">{"@type":"FAQPage"}</script><script type="application/ld+json">${JSON.stringify({
      "@type": "Product",
      name: "MacBook Pro, 14 pouces, puce M6, CPU 12 cœurs, GPU 12 cœurs, 16 Go de mémoire, 1 To de stockage",
      offers: [{ price: 2299, priceCurrency: "EUR" }],
    })}</script>`;
    expect(parseConfigPage(line, page)).toMatchObject({ configKey: M6_KEY, price: 2299 });
    expect(parseConfigPage(line, "<html></html>")).toBeNull();
  });

  it("visits every line in turn", () => {
    const half = 30 * 60 * 1000;
    expect(new Set([0, 1, 2, 3, 4, 5].map((slot) => getLineForRun(slot * half).path)).size).toBe(6);
  });
});

describe("retailer prices", () => {
  it("validates manual input", () => {
    const valid = { configKey: M5_KEY, seller: "Fnac", price: "1899", url: "" };
    expect(parseRetailerPriceInput(valid)).toMatchObject({ price: 1899, seller: "Fnac", url: null });
    expect(() => parseRetailerPriceInput({ ...valid, seller: "Joybuy" })).toThrow();
    expect(() => parseRetailerPriceInput({ ...valid, price: "abc" })).toThrow();
    expect(() => parseRetailerPriceInput({ ...valid, url: "javascript:alert(1)" })).toThrow();
    expect(() => parseRetailerPriceInput({ ...valid, configKey: "macbookpro|x" })).toThrow();
  });

  it("drops stale prices, sooner for Apple than for retailers", () => {
    const checkedAt = "2026-12-01T00:00:00.000Z";
    const after = (days: number) => new Date(checkedAt).getTime() + days * 86_400_000;
    expect(isFreshNewPrice({ seller: "Apple", checkedAt }, after(3))).toBe(false);
    expect(isFreshNewPrice({ seller: "Fnac", checkedAt }, after(3))).toBe(true);
    expect(isFreshNewPrice({ seller: "Fnac", checkedAt }, after(8))).toBe(false);
  });
});
