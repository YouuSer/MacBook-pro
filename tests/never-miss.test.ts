import { describe, expect, it } from "vitest";
import { buildNoticeWebhookRequest, isBriefAbsence, parseAlertRuleInput, ruleMatchesAlertCandidate, type AlertCandidate } from "../lib/alerts";
import { createDefaultFilterState, parseFilterState, serializeFilterState } from "../lib/catalog-filters";
import { normalizeProductFilters, parseMaxPrice } from "../lib/product-filters";
import { buildHealthMessage, getHealthNotice } from "../lib/scan-health";
import { isFullScanSlot } from "../lib/scrape-job";
import { buildWatchlistRule, WATCHLIST } from "../lib/watchlist";

const offer: AlertCandidate = {
  eventType: "new_match",
  partNumber: "G1KK2F/A",
  title: "MacBook Pro 14 pouces reconditionné avec puce M5",
  currentPrice: 2229,
  previousPrice: 2229,
  productLine: "macbookpro",
  chip: "M5",
  memory: "32gb",
  storage: "1tb",
  screenSize: "14inch",
  productUrl: "https://www.apple.com/fr/shop/product/x",
  imageUrl: "",
};
const watchlist = parseAlertRuleInput(buildWatchlistRule("https://discord.com/api/webhooks/1/abc"));
const matches = (patch: Partial<AlertCandidate>) => ruleMatchesAlertCandidate(watchlist, { ...offer, ...patch });

describe("sélection préparée", () => {
  it("retient les Mac choisis sous le budget", () => {
    expect(matches({})).toBe(true);
    expect(matches({ currentPrice: 2500 })).toBe(true);
    expect(matches({ chip: "M4 Pro", memory: "48gb", currentPrice: 2499 })).toBe(true);
    expect(matches({ eventType: "price_drop" })).toBe(true);
  });

  it("écarte le reste", () => {
    expect(matches({ currentPrice: 2500.01 })).toBe(false);
    expect(matches({ memory: "24gb" })).toBe(false);
    expect(matches({ storage: "512gb" })).toBe(false);
    expect(matches({ chip: "M4" })).toBe(false);
    expect(matches({ screenSize: "16inch" })).toBe(false);
    expect(matches({ productLine: "macbookair" })).toBe(false);
  });

  it("choisit le canal d'après l'adresse", () => {
    expect(watchlist.channelType).toBe("discord");
    expect(buildWatchlistRule(" https://hooks.slack.com/services/x ").channelType).toBe("slack");
    expect(watchlist.filters.maxPrice).toBe(WATCHLIST.maxPrice);
  });
});

describe("budget", () => {
  it("lit les montants saisis et ignore le reste", () => {
    expect(parseMaxPrice("2 500 €")).toBe(2500);
    expect(parseMaxPrice(1999)).toBe(1999);
    for (const value of ["", "abc", "0", "-5", null, undefined, {}]) expect(parseMaxPrice(value)).toBeNull();
  });

  it("laisse sans limite les règles créées avant le budget", () => {
    expect(normalizeProductFilters({ chips: ["M5"] }).maxPrice).toBeNull();
  });

  it("survit au passage par l'URL", () => {
    const state = { ...createDefaultFilterState(), maxPrice: 2500 };
    expect(parseFilterState(serializeFilterState(state)).maxPrice).toBe(2500);
    expect(parseFilterState("max=abc").maxPrice).toBeNull();
  });
});

describe("rythme des scans", () => {
  it("lit tout le catalogue à 0 et 30, même avec un léger retard", () => {
    const slots = [0, 4, 10, 20, 30, 39, 40, 50].map((minute) => isFullScanSlot(new Date(Date.UTC(2026, 0, 1, 8, minute))));
    expect(slots).toEqual([true, true, false, false, true, true, false, false]);
  });

  it("ne prend pas une absence d'un seul scan pour un retour", () => {
    expect(isBriefAbsence("2026-12-29T10:00:00.000Z", "2026-12-29T10:20:00.000Z")).toBe(true);
    expect(isBriefAbsence("2026-12-29T10:00:00.000Z", "2026-12-29T11:00:00.000Z")).toBe(false);
    expect(isBriefAbsence(null, "2026-12-29T11:00:00.000Z")).toBe(false);
  });
});

describe("panne de suivi", () => {
  const now = Date.parse("2026-12-29T12:00:00.000Z");
  const notice = (lastHealthyAt: string | null, outageOpen: boolean) => getHealthNotice({ lastHealthyAt, outageOpen, now });

  it("prévient une fois par panne, puis une fois à la reprise", () => {
    expect(notice("2026-12-29T11:30:00.000Z", false)).toBeNull();
    expect(notice("2026-12-29T10:30:00.000Z", false)).toBe("outage");
    expect(notice("2026-12-29T10:30:00.000Z", true)).toBeNull();
    expect(notice("2026-12-29T11:50:00.000Z", true)).toBe("recovery");
    expect(notice(null, false)).toBeNull();
  });

  it("explique la panne dans le format du canal", () => {
    const text = buildHealthMessage("outage", "2026-12-29T10:30:00.000Z", "mac: Apple returned 503");
    expect(text).toContain("11:30");
    expect(text).toContain("503");
    expect(JSON.parse(buildNoticeWebhookRequest("discord", text).body)).toEqual({ content: text });
    expect(JSON.parse(buildNoticeWebhookRequest("slack", text).body)).toEqual({ text });
  });
});
