import { describe, expect, it } from "vitest";
import { describeNewPriceTrend } from "../lib/product-display";

const period = (price: number, day: string) => ({
  price,
  firstSeenAt: `2026-12-${day}T08:00:00.000Z`,
  lastSeenAt: `2026-12-${day}T20:00:00.000Z`,
});

describe("évolution d'un prix neuf", () => {
  it("dit depuis quand le prix tient, ou son dernier mouvement", () => {
    expect(describeNewPriceTrend(undefined)).toBeNull();
    expect(describeNewPriceTrend([period(2739, "10")])).toBe("Inchangé depuis le début du suivi, le 10 déc.");
    expect(describeNewPriceTrend([period(2739, "10"), period(2599, "20")])).toBe("Baisse de 140 € le 20 déc.");
    expect(describeNewPriceTrend([period(2599, "10"), period(2739, "20")])).toBe("Hausse de 140 € le 20 déc.");
  });
});
