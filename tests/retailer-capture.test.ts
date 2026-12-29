import { describe, expect, it, vi } from "vitest";
import { describeMachine, parseMachineKey } from "../lib/new-prices";
import { buildBookmarklet, matchConfigs, parseCaptureHash } from "../lib/retailer-capture";

function runBookmarklet(href: string, page: { ld?: unknown[]; h1?: string; meta?: string }) {
  const open = vi.fn((_url: string, _target: string) => ({}));
  const alert = vi.fn();
  const source = decodeURIComponent(buildBookmarklet("https://monitor.test").slice("javascript:".length));
  const document = {
    title: "Titre",
    querySelectorAll: vi.fn(() => (page.ld ?? []).map((entry) => ({
      textContent: typeof entry === "string" ? entry : JSON.stringify(entry),
    }))),
    querySelector: vi.fn((selector: string) =>
      selector === "h1" ? (page.h1 ? { textContent: page.h1 } : null) : page.meta ? { content: page.meta } : null
    ),
  };
  new Function("location", "document", "window", "alert", source)(new URL(href), document, { open }, alert);
  const target = open.mock.calls[0]?.[0];
  return { capture: target ? parseCaptureHash(new URL(target).hash) : null, target, alert, document };
}

const name = "Apple MacBook Pro 14'' M5 10 coeurs CPU 10 coeurs GPU 16 Go RAM 1 To SSD Noir sidéral";
const product = (offers: unknown, extra = {}) => ({ "@type": "Product", name, offers, ...extra });

describe("bookmarklet", () => {
  it("reads the product data and strips tracking from the link", () => {
    const { capture, target } = runBookmarklet("https://www.fnac.com/a123/w-4?utm=x#top", {
      ld: ["{cassé", { "@graph": [product({ "@type": "Offer", price: 1899.99, seller: { name: "Fnac.com" } })] }],
    });
    expect(target).toMatch(/^https:\/\/monitor\.test\/admin\/alerts#prix-neuf\?/);
    expect(capture).toEqual({ seller: "Fnac", url: "https://www.fnac.com/a123/w-4", title: name, price: "1899.99", warning: null });
  });

  it("never reads an Amazon page", () => {
    const { capture, document } = runBookmarklet("https://www.amazon.fr/Apple-MacBook-Air/dp/B0?tag=z", {
      ld: [product({ price: 1 })],
    });
    expect(document.querySelectorAll).not.toHaveBeenCalled();
    expect(document.querySelector).not.toHaveBeenCalled();
    expect(capture).toMatchObject({ seller: "Amazon", url: "https://www.amazon.fr/Apple-MacBook-Air/dp/B0", price: "" });
  });

  it("does not take marketplace, second-hand or ambiguous prices", () => {
    const read = (offers: unknown, extra = {}) =>
      runBookmarklet("https://www.darty.com/x.html", { ld: [product(offers, extra)] }).capture!;
    expect(read({ price: 1500, seller: { name: "TopDeal" } })).toMatchObject({ price: "", warning: expect.stringContaining("TopDeal") });
    expect(read({ price: 1500, itemCondition: "https://schema.org/RefurbishedCondition" }).price).toBe("");
    expect(read({ price: 1500 }, { name: `${name} Reconditionné` }).price).toBe("");
    expect(read([{ price: 1500 }, { price: 1600 }]).price).toBe("");
    expect(read({ "@type": "AggregateOffer", lowPrice: 1500 }).price).toBe("");
  });

  it("falls back to the page heading and price tag", () => {
    expect(runBookmarklet("https://www.boulanger.com/ref/1", { h1: name, meta: "1 899,00" }).capture).toMatchObject({
      seller: "Boulanger", title: name, price: "1899.00",
    });
  });

  it("refuses other sites and forged links", () => {
    const { target, alert } = runBookmarklet("https://example.com/", {});
    expect(target).toBeUndefined();
    expect(alert).toHaveBeenCalled();
    expect(parseCaptureHash("#prix-neuf?u=https%3A%2F%2Ffnac.com.evil.test%2F")).toBeNull();
    expect(parseCaptureHash("#prix-neuf?u=javascript%3Aalert(1)")).toBeNull();
    expect(parseCaptureHash("")).toBeNull();
  });
});

describe("config matching", () => {
  const configs = [
    "macbookpro|M5|10|10|16GB|1TB|14|STANDARD",
    "macbookpro|M5|10|10|16GB|1TB|14|NANO",
    "macbookpro|M5 PRO|15|16|24GB|1TB|14|STANDARD",
    "macbookpro|M5 PRO|18|20|24GB|1TB|14|STANDARD",
    "macbookpro|M5 PRO|18|20|24GB|1TB|16|STANDARD",
    "imac|M6|10|10|16GB|256GB|24|STANDARD",
    "macbookneo|||||512GB||STANDARD",
  ].map((configKey) => ({ configKey, label: describeMachine(parseMachineKey(configKey)!) }));

  it.each([
    [name, 0],
    ["MacBook Pro 14,2\" Puce M5 Pro CPU 15 cœurs GPU 16 cœurs 24Go 1To", 2],
    ["MacBook Pro 16 M5 Pro 24 Go 1 To SSD", 4],
    ["iMac 23,5'' M6 16 Go 256 Go SSD", 5],
    ["Apple MacBook Neo 13\" A18 Pro 8 Go 512 Go", 6],
  ])("recognises %s", (title, index) => {
    expect(matchConfigs(title, configs).selected).toBe(configs[index].configKey);
  });

  it("offers candidates instead of guessing", () => {
    const vague = matchConfigs("MacBook Pro 14\" M5 Pro 24 Go 1 To", configs);
    expect(vague.selected).toBeNull();
    expect(vague.candidates).toHaveLength(2);
    expect(matchConfigs("MacBook Pro 14\" M5", configs).selected).toBeNull();
    expect(matchConfigs("MacBook Pro 14\" M5 CPU 9 GPU 9 16 Go 1 To", configs).selected).toBeNull();
    expect(matchConfigs("Coque iPhone", configs)).toEqual({ candidates: [], selected: null });
  });
});
