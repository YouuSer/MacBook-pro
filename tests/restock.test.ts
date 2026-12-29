import { describe, expect, it } from "vitest";
import { getAdvice, getAnswer, getRestockStats, type AdviceKind } from "../lib/restock";

const NOW = Date.parse("2026-12-29T12:00:00.000Z");
const HOUR = 3600000;
const ago = (days: number) => new Date(NOW - days * 24 * HOUR).toISOString();

// Chaque période : [début, fin, prix], en jours avant maintenant.
function rows(periods: Array<[number, number, number?]>, partNumber = "A") {
  return periods.map(([from, to, price = 2229]) => ({ partNumber, price, firstSeenAt: ago(from), lastSeenAt: ago(to) }));
}

function advise(periods: Array<[number, number, number?]>, options: { available?: boolean; discouraged?: string } = {}) {
  const isAvailable = options.available ?? false;
  return getAdvice({
    stats: getRestockStats(rows(periods), isAvailable, NOW),
    isAvailable,
    maxPrice: 2500,
    discouraged: options.discouraged ?? null,
  });
}

describe("statistiques de retour", () => {
  it("mesure les absences, sans compter les coupures de moins d'un jour", () => {
    const stats = getRestockStats(rows([[40, 39], [38.8, 38], [30, 29], [10, 9]]), false, NOW)!;
    expect(stats.periods).toHaveLength(4);
    expect(stats.recentReturns).toBe(2);
    expect(stats.typicalAbsenceDays).toBeCloseTo(13.5);
    expect(stats.longestAbsenceDays).toBeCloseTo(19);
    expect(stats.absentDays).toBeCloseTo(9);
    expect([stats.comparableAbsences, stats.endedSoon]).toEqual([1, 1]);
  });

  it("réunit les coloris et retient le moins cher du dernier passage", () => {
    const stats = getRestockStats([...rows([[10, 8, 2389]]), ...rows([[9, 8, 2229], [50, 49, 2049]], "B")], false, NOW)!;
    expect(stats.periods).toHaveLength(2);
    expect([stats.lastPrice, stats.lowestPrice]).toEqual([2229, 2049]);
  });

  it("reste vide sans historique", () => {
    expect(getRestockStats([], false, NOW)).toBeNull();
  });
});

describe("conseil", () => {
  it("conseille d'acheter en stock, sauf prix déconseillé", () => {
    expect(advise([[1, 0]], { available: true }).kind).toBe("buy");
    expect(advise([[1, 0]], { available: true, discouraged: "Neuf trop proche." })).toMatchObject({ kind: "skip", reason: "Neuf trop proche." });
  });

  it("signale le budget avant tout, même en stock", () => {
    expect(advise([[1, 0, 2689]], { available: true })).toMatchObject({ kind: "over-budget", reason: "189 € au-dessus de ta limite, mais en stock." });
    expect(advise([[1, 0, 2500]], { available: true }).kind).toBe("buy");
  });

  it("conseille d'attendre quand les absences aussi longues ont vite pris fin", () => {
    const advice = advise([[70, 69], [59, 58], [47, 46], [35, 34], [5, 5]]);
    expect(advice.kind).toBe("wait");
    expect(advice.reason).toContain("3 fois sur 4");
  });

  it("déconseille d'attendre quand elles se sont éternisées", () => {
    expect(advise([[200, 199], [150, 149], [100, 99], [50, 49], [5, 4]])).toMatchObject({ kind: "skip", label: "N'attends plus" });
    expect(advise([[80, 79], [70, 69], [60, 59]]).reason).toContain("plus longtemps que jamais");
  });

  it("ne se prononce pas sans assez de précédents", () => {
    expect(advise([[20, 19]]).kind).toBe("unknown");
    expect(advise([[30, 29], [5, 4]]).kind).toBe("unknown");
    expect(advise([]).label).toBe("Jamais vu");
  });
});

describe("réponse en haut de page", () => {
  const pick = (kind: AdviceKind) => ({ advice: { kind, label: "", reason: "" } });

  it("retient le mieux classé qu'on peut acheter ou attendre", () => {
    const picks = [pick("over-budget"), pick("wait"), pick("buy")];
    expect(getAnswer(picks)).toEqual({ kind: "wait", pick: picks[1] });
    expect(getAnswer([pick("skip"), pick("unknown")])).toEqual({ kind: "none" });
  });
});
