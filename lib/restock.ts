import { buildAppearancePeriodsFromHistory, type AppearancePeriod, type PriceHistoryPeriod } from "./tracking";

const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;
const SAME_OFFER_GAP = 75 * 60 * 1000;

export const RECENT_DAYS = 90;
export const HORIZON_DAYS = 14;
// En dessous, une fréquence passée ne dit rien de fiable.
const MIN_COMPARABLE_ABSENCES = 3;

export interface RestockStats {
  periods: AppearancePeriod[];
  lastSeenAt: string;
  lastPrice: number;
  lowestPrice: number;
  // Un retour suit au moins un jour d'absence : les coupures de quelques heures n'en sont pas.
  recentReturns: number;
  typicalAbsenceDays: number | null;
  longestAbsenceDays: number | null;
  typicalStockHours: number;
  absentDays: number;
  // Absences passées au moins aussi longues que l'actuelle, et celles finies dans les 14 jours suivants.
  comparableAbsences: number;
  endedSoon: number;
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const length = ({ firstSeenAt, lastSeenAt }: AppearancePeriod) =>
  Date.parse(lastSeenAt) - Date.parse(firstSeenAt);

export function getRestockStats(rows: PriceHistoryPeriod[], isAvailable: boolean, now: number): RestockStats | null {
  if (rows.length === 0) {
    return null;
  }

  const periods = buildAppearancePeriodsFromHistory(rows, SAME_OFFER_GAP);
  const last = periods[periods.length - 1];
  // Plusieurs coloris peuvent finir ensemble à des prix différents : on retient le moins cher.
  const lastPrice = Math.min(
    ...rows.filter((row) => row.lastSeenAt === last.lastSeenAt).map((row) => row.price)
  );
  const absences = periods.slice(1).flatMap((period, index) => {
    const endedAt = Date.parse(period.firstSeenAt);
    const days = (endedAt - Date.parse(periods[index].lastSeenAt)) / DAY;
    return days >= 1 ? [{ days, endedAt }] : [];
  });
  const days = absences.map((absence) => absence.days);
  const absentDays = isAvailable ? 0 : (now - Date.parse(last.lastSeenAt)) / DAY;
  const comparable = days.filter((value) => value >= absentDays);

  return {
    periods,
    lastSeenAt: last.lastSeenAt,
    lastPrice,
    lowestPrice: Math.min(...rows.map((row) => row.price)),
    recentReturns: absences.filter(({ endedAt }) => endedAt >= now - RECENT_DAYS * DAY).length,
    typicalAbsenceDays: days.length > 0 ? median(days) : null,
    longestAbsenceDays: days.length > 0 ? Math.max(...days) : null,
    typicalStockHours: median(periods.map(length)) / HOUR,
    absentDays,
    comparableAbsences: comparable.length,
    endedSoon: comparable.filter((value) => value <= absentDays + HORIZON_DAYS).length,
  };
}

export type AdviceKind = "buy" | "wait" | "skip" | "over-budget" | "unknown";

export interface Advice {
  kind: AdviceKind;
  label: string;
  reason: string;
}

export function formatDays(days: number) {
  const rounded = Math.round(days);
  return rounded < 1 ? "moins d'un jour" : `${rounded}\u00a0jour${rounded > 1 ? "s" : ""}`;
}

export function formatStockTime(hours: number) {
  return hours < 1 ? "moins d'une heure" : hours < 48 ? `${Math.round(hours)}\u00a0h` : formatDays(hours / 24);
}

// discouraged : raison de ne pas acheter malgré le stock (neuf trop proche, prix au-dessus de l'habituel).
export function getAdvice(args: {
  stats: RestockStats | null;
  isAvailable: boolean;
  maxPrice: number;
  discouraged: string | null;
}): Advice {
  const { stats, isAvailable, maxPrice, discouraged } = args;

  if (!stats) {
    return { kind: "unknown", label: "Jamais vu", reason: "Apple ne l'a pas encore proposé en reconditionné." };
  }

  if (stats.lastPrice > maxPrice) {
    const extra = Math.round(stats.lastPrice - maxPrice).toLocaleString("fr-FR");
    return {
      kind: "over-budget",
      label: "Hors budget",
      reason: `${extra} € au-dessus de ta limite${isAvailable ? ", mais en stock" : " à son dernier passage"}.`,
    };
  }

  if (isAvailable) {
    return discouraged
      ? { kind: "skip", label: "N'achète pas à ce prix", reason: discouraged }
      : {
          kind: "buy",
          label: "Achète",
          reason: `En stock et dans ton budget. Il reste en général ${formatStockTime(stats.typicalStockHours)}.`,
        };
  }

  if (stats.longestAbsenceDays === null) {
    return { kind: "unknown", label: "Imprévisible", reason: "Vu une seule fois, impossible d'estimer un retour." };
  }

  const absence = formatDays(stats.absentDays);

  if (stats.comparableAbsences === 0) {
    return { kind: "skip", label: "N'attends plus", reason: `Absent depuis ${absence}, plus longtemps que jamais.` };
  }

  if (stats.comparableAbsences < MIN_COMPARABLE_ABSENCES) {
    return {
      kind: "unknown",
      label: "Incertain",
      reason: `Absent depuis ${absence}. Trop peu de précédents aussi longs pour se prononcer.`,
    };
  }

  const record = `${stats.endedSoon} fois sur ${stats.comparableAbsences}`;
  return stats.endedSoon * 2 >= stats.comparableAbsences
    ? {
        kind: "wait",
        label: "Attends",
        reason: `Absent depuis ${absence}. Quand il a manqué aussi longtemps, il est revenu dans les ${HORIZON_DAYS} jours ${record}.`,
      }
    : {
        kind: "skip",
        label: "N'attends plus",
        reason: `Absent depuis ${absence}. Quand il a manqué aussi longtemps, il n'est revenu dans les ${HORIZON_DAYS} jours que ${record}.`,
      };
}

export type Answer<T> = { kind: "buy" | "wait"; pick: T } | { kind: "none" };

// Le mieux classé qu'on peut acheter ou raisonnablement attendre.
export function getAnswer<T extends { advice: Advice }>(picks: T[]): Answer<T> {
  const pick = picks.find(({ advice }) => advice.kind === "buy" || advice.kind === "wait");
  return pick ? { kind: pick.advice.kind as "buy" | "wait", pick } : { kind: "none" };
}
