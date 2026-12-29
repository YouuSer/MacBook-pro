import { describe, expect, it } from "vitest";
import {
  buildFavoriteConfigIdentity,
  buildFavoriteConfigKey,
  getFavoriteEventCandidate,
  getFavoriteRecipients,
  type FavoriteProductMatch,
} from "../lib/favorites";

const baseProduct = {
  title:
    "MacBook Pro 14 pouces reconditionné avec puce Apple M5, CPU 10 cœurs, GPU 10 cœurs - Noir sidéral",
  partNumber: "FDE04F/A",
  productLine: "pro" as const,
  chip: "M5",
  screenSize: "14inch",
  memory: "16gb",
  storage: "512gb",
  color: "spaceblack",
  releaseYear: "2025",
};

const baseMatch: FavoriteProductMatch = {
  ...baseProduct,
  currentPrice: 1519,
  lastSeen: "2026-04-11T15:46:48.728Z",
  productUrl: "https://www.apple.com/fr/shop/product/ABC",
  imageUrl: "https://store.storeimages.cdn-apple.com/example.jpg",
};

describe("favorite config normalization", () => {
  it("keeps the same key for the same config with a different SKU", () => {
    expect(
      buildFavoriteConfigKey(baseProduct)
    ).toBe(
      buildFavoriteConfigKey({
        ...baseProduct,
        partNumber: "ZZZ99F/A",
      })
    );
  });

  it("changes the key when RAM differs", () => {
    expect(
      buildFavoriteConfigKey(baseProduct)
    ).not.toBe(
      buildFavoriteConfigKey({
        ...baseProduct,
        memory: "24gb",
      })
    );
  });

  it("changes the key when storage differs", () => {
    expect(
      buildFavoriteConfigKey(baseProduct)
    ).not.toBe(
      buildFavoriteConfigKey({
        ...baseProduct,
        storage: "1tb",
      })
    );
  });

  it("ignores the color and leaves it out of the label", () => {
    const silver = {
      ...baseProduct,
      color: "silver",
      title: baseProduct.title.replace("Noir sidéral", "Argent"),
    };

    expect(buildFavoriteConfigKey(silver)).toBe(buildFavoriteConfigKey(baseProduct));
    expect(buildFavoriteConfigIdentity(silver).label).toBe(
      "MacBook Pro 14 pouces reconditionné avec puce Apple M5, CPU 10 cœurs, GPU 10 cœurs, 16 Go, 512 Go"
    );
    expect(
      buildFavoriteConfigIdentity({
        ...baseProduct,
        memory: "",
        storage: "1tb",
        title: "iPhone 16 Pro 1 To reconditionné - Titane noir (déverrouillé)",
      }).label
    ).toBe("iPhone 16 Pro 1 To reconditionné");
  });

  it("changes the key when nano-texture differs", () => {
    expect(
      buildFavoriteConfigKey(baseProduct)
    ).not.toBe(
      buildFavoriteConfigKey({
        ...baseProduct,
        title:
          "MacBook Pro 14 pouces reconditionné avec puce Apple M5, CPU 10 cœurs, GPU 10 cœurs et écran nano-texturé - Noir sidéral",
      })
    );
  });
});

describe("favorite recipients", () => {
  const discord = { webhookUrl: "https://discord.test/1", channelType: "discord" as const };
  const slack = { webhookUrl: "https://slack.test/1", channelType: "slack" as const };
  const base = { partNumbers: ["A", "B"], rules: [discord, slack, discord], alreadySent: [] };

  it("writes once per address used by the active alerts", () => {
    expect(getFavoriteRecipients({ ...base, eventType: "reappearance" })).toEqual([discord, slack]);
  });

  it("skips an address that just received the same config", () => {
    const alreadySent = [
      { webhookUrl: discord.webhookUrl, partNumber: "B" },
      { webhookUrl: slack.webhookUrl, partNumber: "OTHER" },
    ];
    expect(getFavoriteRecipients({ ...base, alreadySent, eventType: "price_drop" })).toEqual([slack]);
  });

  it("never sends a disappearance", () => {
    expect(getFavoriteRecipients({ ...base, eventType: "expiration" })).toEqual([]);
  });
});

describe("favorite event detection", () => {
  it("emits a reappearance when an unavailable favorite matches again", () => {
    const transition = getFavoriteEventCandidate({
      favoriteId: 1,
      previous: {
        currentState: "unavailable",
        bestCurrentPrice: 1599,
        sourcePartNumber: baseMatch.partNumber,
        label: baseMatch.title,
      },
      matches: [baseMatch],
    });

    expect(transition.event?.eventType).toBe("reappearance");
    expect(transition.event?.previousPrice).toBe(1599);
  });

  it("emits an expiration when an available favorite no longer matches", () => {
    const transition = getFavoriteEventCandidate({
      favoriteId: 1,
      previous: {
        currentState: "available",
        bestCurrentPrice: 1519,
        sourcePartNumber: baseMatch.partNumber,
        label: baseMatch.title,
      },
      matches: [],
    });

    expect(transition.event?.eventType).toBe("expiration");
    expect(transition.event?.currentPrice).toBeNull();
  });

  it("emits a price_drop when the best current price decreases", () => {
    const transition = getFavoriteEventCandidate({
      favoriteId: 1,
      previous: {
        currentState: "available",
        bestCurrentPrice: 1599,
        sourcePartNumber: baseMatch.partNumber,
        label: baseMatch.title,
      },
      matches: [{ ...baseMatch, currentPrice: 1499 }],
    });

    expect(transition.event?.eventType).toBe("price_drop");
    expect(transition.event?.previousPrice).toBe(1599);
    expect(transition.event?.currentPrice).toBe(1499);
  });

  it("does not emit an event when the best price is unchanged", () => {
    const transition = getFavoriteEventCandidate({
      favoriteId: 1,
      previous: {
        currentState: "available",
        bestCurrentPrice: 1519,
        sourcePartNumber: baseMatch.partNumber,
        label: baseMatch.title,
      },
      matches: [baseMatch],
    });

    expect(transition.event).toBeNull();
  });

  it("does not emit price_drop on the same run as a reappearance", () => {
    const transition = getFavoriteEventCandidate({
      favoriteId: 1,
      previous: {
        currentState: "unavailable",
        bestCurrentPrice: 1799,
        sourcePartNumber: baseMatch.partNumber,
        label: baseMatch.title,
      },
      matches: [{ ...baseMatch, currentPrice: 1499 }],
    });

    expect(transition.event?.eventType).toBe("reappearance");
    expect(transition.event?.currentPrice).toBe(1499);
  });
});
