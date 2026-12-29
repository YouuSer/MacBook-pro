import { and, desc, eq, inArray, isNull, notLike, or } from "drizzle-orm";
import { buildNoticeWebhookRequest, type AlertChannelType } from "./alerts";
import { getDb } from "./db";
import { alertRules, favoriteNotificationSettings, scrapeRuns } from "./schema";

// Deux scans complets manqués.
export const OUTAGE_AFTER_MS = 60 * 60 * 1000;

const OUTAGE_STATUS = "outage_notified";
const RECOVERY_STATUS = "outage_resolved";

export type HealthNotice = "outage" | "recovery" | null;

export function isScanStale(lastHealthyAt: string | null, now: number) {
  return lastHealthyAt !== null && now - Date.parse(lastHealthyAt) > OUTAGE_AFTER_MS;
}

// Un seul message par panne, puis un seul à la reprise.
export function getHealthNotice(args: {
  lastHealthyAt: string | null;
  outageOpen: boolean;
  now: number;
}): HealthNotice {
  const stale = isScanStale(args.lastHealthyAt, args.now);

  if (stale) {
    return args.outageOpen ? null : "outage";
  }

  return args.outageOpen ? "recovery" : null;
}

function formatTime(value: string) {
  return new Date(value).toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "short",
    timeStyle: "short",
  });
}

export function buildHealthMessage(
  notice: Exclude<HealthNotice, null>,
  lastHealthyAt: string,
  errorMessage: string | null
) {
  if (notice === "recovery") {
    return "Suivi rétabli : les Mac reconditionnés sont de nouveau lus normalement.";
  }

  const cause = errorMessage ? ` Dernière erreur : ${errorMessage.slice(0, 200)}.` : "";
  return `Suivi en panne : aucun relevé des Mac depuis le ${formatTime(lastHealthyAt)}. Tu peux rater un retour en stock, vérifie directement chez Apple.${cause}`;
}

async function loadDestinations() {
  const db = getDb();
  const [rules, settings] = await Promise.all([
    db
      .select({ url: alertRules.webhookUrl, channel: alertRules.channelType })
      .from(alertRules)
      .where(eq(alertRules.enabled, true)),
    db
      .select({ url: favoriteNotificationSettings.webhookUrl, channel: favoriteNotificationSettings.channelType })
      .from(favoriteNotificationSettings)
      .where(eq(favoriteNotificationSettings.enabled, true)),
  ]);

  return new Map([...rules, ...settings].filter(({ url }) => url).map(({ url, channel }) => [url, channel]));
}

export async function sendNotice(url: string, channel: string, text: string) {
  const request = buildNoticeWebhookRequest(channel as AlertChannelType, text);
  const response = await fetch(url, {
    method: "POST",
    ...request,
    signal: AbortSignal.timeout(8000),
  }).catch(() => {
    throw new Error("Webhook injoignable : vérifiez son adresse.");
  });

  if (!response.ok) {
    throw new Error(`Le webhook a répondu ${response.status}.`);
  }
}

// Un scan ne compte que si la page Mac a été lue : c'est elle qui porte les alertes.
export async function getLastHealthyScanAt() {
  const [run] = await getDb()
    .select({ scrapedAt: scrapeRuns.scrapedAt })
    .from(scrapeRuns)
    .where(
      and(
        eq(scrapeRuns.status, "success"),
        or(isNull(scrapeRuns.errorMessage), notLike(scrapeRuns.errorMessage, "%mac: %"))
      )
    )
    .orderBy(desc(scrapeRuns.scrapedAt))
    .limit(1);
  return run?.scrapedAt ?? null;
}

export async function checkScanHealth(now = new Date()) {
  const db = getDb();
  const [lastHealthyAt, [lastNotice], [lastFailure]] = await Promise.all([
    getLastHealthyScanAt(),
    db
      .select({ status: scrapeRuns.status })
      .from(scrapeRuns)
      .where(inArray(scrapeRuns.status, [OUTAGE_STATUS, RECOVERY_STATUS]))
      .orderBy(desc(scrapeRuns.scrapedAt))
      .limit(1),
    db
      .select({ scrapedAt: scrapeRuns.scrapedAt, errorMessage: scrapeRuns.errorMessage })
      .from(scrapeRuns)
      .where(eq(scrapeRuns.status, "error"))
      .orderBy(desc(scrapeRuns.scrapedAt))
      .limit(1),
  ]);
  const notice = getHealthNotice({
    lastHealthyAt,
    outageOpen: lastNotice?.status === OUTAGE_STATUS,
    now: now.getTime(),
  });

  if (!notice || !lastHealthyAt) {
    return "ok";
  }

  const cause = lastFailure && lastFailure.scrapedAt > lastHealthyAt ? lastFailure.errorMessage : null;
  const text = buildHealthMessage(notice, lastHealthyAt, cause);
  const destinations = await loadDestinations();
  const results = await Promise.allSettled(
    Array.from(destinations, ([url, channel]) => sendNotice(url, channel, text))
  );

  // Rien n'est noté tant qu'aucun message n'est parti : le prochain contrôle réessaiera.
  if (!results.some((result) => result.status === "fulfilled")) {
    return `${notice}: not delivered`;
  }

  await db.insert(scrapeRuns).values({
    scrapedAt: now.toISOString(),
    status: notice === "outage" ? OUTAGE_STATUS : RECOVERY_STATUS,
    errorMessage: cause,
  });
  return `${notice}: delivered`;
}
