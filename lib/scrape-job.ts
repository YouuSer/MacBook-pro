import { getDb } from "./db";
import {
  alertDeliveries,
  alertRules,
  favoriteConfigs,
  favoriteEvents,
  priceHistory,
  products,
  scrapeRuns,
} from "./schema";
import { scrapeAppleRefurb } from "./scraper";
import { desc, eq } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import {
  buildAlertWebhookRequest,
  getAlertCandidateForScrapedProduct,
  isBriefAbsence,
  parseAlertRuleRow,
  ruleMatchesAlertCandidate,
  type AlertCandidate,
  type AlertRule,
  type AlertRuleRow,
} from "./alerts";
import {
  buildFavoriteWebhookRequest,
  getFavoriteEventCandidate,
  matchesFavoriteConfig,
  getFavoriteRecipients,
  type FavoriteEventCandidate,
  type FavoriteRecipient,
  type FavoriteState,
  toFavoriteProductMatch,
} from "./favorites";
import type { ScrapedProduct } from "./scraper";
import { CATEGORIES, resolveCategory, resolveProductLine, type Category } from "./product-catalog";

// Écritures envoyées par lots pour tenir dans la durée maximale d'une fonction Netlify.
const WRITE_BATCH_SIZE = 200;

async function loadActiveAlertRules() {
  const db = getDb();
  const rows = await db
    .select()
    .from(alertRules)
    .where(eq(alertRules.enabled, true))
    .orderBy(desc(alertRules.updatedAt));

  return rows
    .map((row) => parseAlertRuleRow(row as AlertRuleRow))
    .filter((rule) => rule.enabled);
}

async function storeAlertDelivery(args: {
  rule: AlertRule;
  candidate: AlertCandidate;
  status: "success" | "error";
  errorMessage: string | null;
  now: string;
}) {
  const db = getDb();
  await db.insert(alertDeliveries).values({
    ruleId: args.rule.id,
    partNumber: args.candidate.partNumber,
    productTitle: args.candidate.title,
    eventType: args.candidate.eventType,
    currentPrice: args.candidate.currentPrice,
    previousPrice: args.candidate.previousPrice,
    status: args.status,
    errorMessage: args.errorMessage,
    scrapedAt: args.now,
    createdAt: args.now,
  });
}

async function deliverAlert(rule: AlertRule, candidate: AlertCandidate, now: string) {
  let status: "success" | "error" = "success";
  let errorMessage: string | null = null;

  try {
    const request = buildAlertWebhookRequest(rule, candidate);
    const response = await fetch(rule.webhookUrl, {
      method: "POST",
      headers: request.headers,
      body: request.body,
    });

    if (!response.ok) {
      status = "error";
      errorMessage = `Webhook returned ${response.status}`;
    }
  } catch (error) {
    status = "error";
    errorMessage = error instanceof Error ? error.message : "Unknown webhook error";
  }

  try {
    await storeAlertDelivery({
      rule,
      candidate,
      status,
      errorMessage,
      now,
    });
  } catch (error) {
    console.error("Failed to store alert delivery", error);
  }
}

// Renvoie les couples adresse / offre déjà traités, pour ne pas répéter un favori.
async function deliverAlertNotifications(rules: AlertRule[], candidates: AlertCandidate[], now: string) {
  const matches = candidates.flatMap((candidate) =>
    rules.filter((rule) => ruleMatchesAlertCandidate(rule, candidate)).map((rule) => ({ rule, candidate }))
  );

  await Promise.allSettled(matches.map(({ rule, candidate }) => deliverAlert(rule, candidate, now)));

  return matches.map(({ rule, candidate }) => ({
    webhookUrl: rule.webhookUrl,
    partNumber: candidate.partNumber,
  }));
}

async function storeFavoriteEvent(args: {
  candidate: FavoriteEventCandidate;
  deliveryStatus: "success" | "error" | null;
  deliveryError: string | null;
  deliveredAt: string | null;
  now: string;
}) {
  const db = getDb();

  await db.insert(favoriteEvents).values({
    favoriteId: args.candidate.favoriteId,
    eventType: args.candidate.eventType,
    partNumber: args.candidate.partNumber,
    productTitle: args.candidate.productTitle,
    currentPrice: args.candidate.currentPrice,
    previousPrice: args.candidate.previousPrice,
    deliveryStatus: args.deliveryStatus,
    deliveryError: args.deliveryError,
    deliveredAt: args.deliveredAt,
    createdAt: args.now,
  });
}

async function postFavoriteEvent(
  { webhookUrl, channelType }: FavoriteRecipient,
  favoriteLabel: string,
  candidate: FavoriteEventCandidate
) {
  try {
    const request = buildFavoriteWebhookRequest(channelType, favoriteLabel, candidate);
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: request.headers,
      body: request.body,
    });
    return response.ok ? null : `Webhook returned ${response.status}`;
  } catch (error) {
    return error instanceof Error ? error.message : "Unknown webhook error";
  }
}

async function deliverFavoriteEvent(args: {
  candidate: FavoriteEventCandidate;
  favoriteLabel: string;
  recipients: FavoriteRecipient[];
  now: string;
}) {
  const errors = (
    await Promise.all(
      args.recipients.map((recipient) => postFavoriteEvent(recipient, args.favoriteLabel, args.candidate))
    )
  ).filter((error) => error !== null);
  const deliveryStatus =
    args.recipients.length === 0 ? null : errors.length > 0 ? ("error" as const) : ("success" as const);

  try {
    await storeFavoriteEvent({
      candidate: args.candidate,
      deliveryStatus,
      deliveryError: errors.length > 0 ? errors.join(" | ") : null,
      deliveredAt: deliveryStatus === "success" ? args.now : null,
      now: args.now,
    });
  } catch (error) {
    console.error("Failed to store favorite event", error);
  }
}

async function syncFavoriteConfigsAfterScrape(
  now: string,
  rules: AlertRule[],
  alreadySent: Awaited<ReturnType<typeof deliverAlertNotifications>>
) {
  const db = getDb();
  const [favoriteRows, productRows] = await Promise.all([
    db.select().from(favoriteConfigs),
    db
      .select({
        partNumber: products.partNumber,
        title: products.title,
        currentPrice: products.currentPrice,
        productLine: products.productLine,
        chip: products.chip,
        screenSize: products.screenSize,
        memory: products.memory,
        storage: products.storage,
        color: products.color,
        releaseYear: products.releaseYear,
        productUrl: products.productUrl,
        imageUrl: products.imageUrl,
        lastSeen: products.lastSeen,
      })
      .from(products),
  ]);

  if (favoriteRows.length === 0) {
    return;
  }

  const trackedProducts = productRows
    .map((product) => toFavoriteProductMatch(product))
    .filter(
      (product): product is NonNullable<ReturnType<typeof toFavoriteProductMatch>> =>
        product !== null
    );
  const currentProducts = trackedProducts.filter((product) => product.lastSeen === now);
  const pendingEvents: Array<{
    candidate: FavoriteEventCandidate;
    favoriteLabel: string;
    recipients: FavoriteRecipient[];
  }> = [];

  for (const favorite of favoriteRows) {
    const matches = currentProducts.filter((product) =>
      matchesFavoriteConfig(product, favorite.configKey)
    );
    const previousState: FavoriteState =
      favorite.currentState === "available" ? "available" : "unavailable";
    const transition = getFavoriteEventCandidate({
      favoriteId: favorite.id,
      previous: {
        currentState: previousState,
        bestCurrentPrice: favorite.bestCurrentPrice,
        sourcePartNumber: favorite.sourcePartNumber,
        label: favorite.label,
      },
      matches,
    });

    await db
      .update(favoriteConfigs)
      .set({
        currentState: transition.nextState,
        bestCurrentPrice: transition.nextBestPrice,
        lastMatchedAt: transition.lastMatchedAt ?? favorite.lastMatchedAt,
        lastEventAt: transition.event ? now : favorite.lastEventAt,
        updatedAt: now,
      })
      .where(eq(favoriteConfigs.id, favorite.id));

    const isFlicker =
      transition.event?.eventType === "reappearance" && isBriefAbsence(favorite.lastMatchedAt, now);

    if (transition.event && !isFlicker) {
      pendingEvents.push({
        candidate: transition.event,
        favoriteLabel: favorite.label,
        recipients: getFavoriteRecipients({
          eventType: transition.event.eventType,
          partNumbers: matches.map((product) => product.partNumber),
          rules,
          alreadySent,
        }),
      });
    }
  }

  if (pendingEvents.length === 0) {
    return;
  }

  await Promise.allSettled(
    pendingEvents.map((event) =>
      deliverFavoriteEvent({
        candidate: event.candidate,
        favoriteLabel: event.favoriteLabel,
        recipients: event.recipients,
        now,
      })
    )
  );
}

function toAlertCandidate(product: ScrapedProduct, existingProduct: {
  currentPrice: number;
  lastSeen: string;
} | undefined, lastSuccessfulScrapedAt: string | null) {
  return getAlertCandidateForScrapedProduct({
    existingProduct,
    lastSuccessfulScrapedAt,
    scrapedProduct: {
      partNumber: product.partNumber,
      title: product.title,
      currentPrice: product.currentPrice,
      productLine: product.productLine,
      chip: product.chip,
      memory: product.memory,
      storage: product.storage,
      screenSize: product.screenSize,
      productUrl: product.productUrl,
      imageUrl: product.imageUrl,
    },
  });
}

// Un échec est enregistré lui aussi : sans trace en base, une panne passe inaperçue.
export async function runScrapeJob(categories: readonly Category[] = CATEGORIES) {
  try {
    return await scanCategories(categories);
  } catch (error) {
    try {
      await getDb().insert(scrapeRuns).values({
        scrapedAt: new Date().toISOString(),
        status: "error",
        errorMessage: error instanceof Error ? error.message : String(error),
      });
    } catch (logError) {
      console.error("Failed to store scrape error", logError);
    }

    throw error;
  }
}

async function hasActiveAlert() {
  const db = getDb();
  const rules = await db
    .select({ id: alertRules.id })
    .from(alertRules)
    .where(eq(alertRules.enabled, true))
    .limit(1);
  return rules.length > 0;
}

// Appelé toutes les 10 minutes : tout le catalogue à 0 et 30, les Mac seuls entre-temps, et
// seulement si une alerte est active : sans elle, personne ne serait prévenu, favoris compris.
export function isFullScanSlot(date: Date) {
  return date.getUTCMinutes() % 30 < 10;
}

export async function runScheduledScan(date = new Date()) {
  if (isFullScanSlot(date)) {
    return runScrapeJob();
  }

  return (await hasActiveAlert()) ? runScrapeJob(["mac"]) : null;
}

async function scanCategories(categories: readonly Category[]) {
  const db = getDb();
  const now = new Date().toISOString();
  const alertCandidates: AlertCandidate[] = [];

  const { products: scraped, totalFound, failedCategories } = await scrapeAppleRefurb(categories);

  // Get existing products to detect new ones
  const existing = await db.select().from(products);
  const existingMap = new Map(existing.map((p) => [p.partNumber, p]));
  // Premier scrape d'une catégorie : tout son catalogue serait « nouveau ». On enregistre
  // les offres sans envoyer d'alertes new_match pour éviter d'inonder les webhooks.
  const knownCategories = new Set(
    existing.map((row) =>
      resolveCategory(row.category, resolveProductLine(row.productLine, row.title) ?? "")
    )
  );

  // On se base sur le dernier run reussi uniquement.
  // Un run en erreur ou un run concurrent ne doit pas créer une "réapparition" artificielle.
  const lastSuccessfulRun = await db
    .select({ scrapedAt: scrapeRuns.scrapedAt })
    .from(scrapeRuns)
    .where(eq(scrapeRuns.status, "success"))
    .orderBy(desc(scrapeRuns.scrapedAt))
    .limit(1);
  const lastSuccessfulScrapedAt = lastSuccessfulRun[0]?.scrapedAt ?? null;

  let newCount = 0;
  // Dernière ligne d'historique de chaque produit, chargée en une requête : la fonction Netlify
  // est limitée en durée, on évite donc tout aller-retour Turso par produit.
  const latestHistory = new Map<string, { id: number; price: number }>();
  for (const entry of await db
    .select({ id: priceHistory.id, partNumber: priceHistory.partNumber, price: priceHistory.price })
    .from(priceHistory)
    .orderBy(priceHistory.lastSeenAt)) {
    latestHistory.set(entry.partNumber, { id: entry.id, price: entry.price });
  }
  const writes: BatchItem<"sqlite">[] = [];

  for (const p of scraped) {
    const exists = existingMap.get(p.partNumber);
    const alertCandidate = toAlertCandidate(p, exists, lastSuccessfulScrapedAt);
    const isReappearing =
      alertCandidate?.eventType === "new_match" && Boolean(exists);

    if (
      alertCandidate &&
      !(exists && isReappearing && isBriefAbsence(exists.lastSeen, now) && p.currentPrice >= exists.currentPrice) &&
      (alertCandidate.eventType !== "new_match" || knownCategories.has(p.category))
    ) {
      alertCandidates.push(alertCandidate);
    }

    const values = {
      title: p.title,
      currentPrice: p.currentPrice,
      originalPrice: p.originalPrice,
      savingsPercent: p.savingsPercent,
      savings: p.savings,
      category: p.category,
      productLine: p.productLine,
      productLineLabel: p.productLineLabel || null,
      chip: p.chip,
      screenSize: p.screenSize,
      memory: p.memory,
      storage: p.storage,
      color: p.color,
      releaseYear: p.releaseYear,
      productUrl: p.productUrl,
      imageUrl: p.imageUrl,
      lastSeen: now,
    };

    if (exists) {
      writes.push(
        db
          .update(products)
          .set({ ...values, ...(isReappearing ? { firstSeen: now } : {}) })
          .where(eq(products.partNumber, p.partNumber))
      );
    } else {
      writes.push(db.insert(products).values({ ...values, partNumber: p.partNumber, firstSeen: now }));
      newCount++;
    }

    // Consolidate price history: update lastSeenAt if price unchanged, otherwise insert new row
    // Si réapparition après expiration, toujours créer une nouvelle ligne (date de fin figée)
    const lastEntry = latestHistory.get(p.partNumber);

    if (!isReappearing && lastEntry && lastEntry.price === p.currentPrice) {
      writes.push(
        db.update(priceHistory).set({ lastSeenAt: now }).where(eq(priceHistory.id, lastEntry.id))
      );
    } else {
      writes.push(
        db.insert(priceHistory).values({
          partNumber: p.partNumber,
          price: p.currentPrice,
          firstSeenAt: now,
          lastSeenAt: now,
        })
      );
    }
  }

  // Une catégorie en échec ou non scannée ne doit pas faire expirer ses offres : on prolonge
  // celles qui étaient disponibles au run précédent.
  const unread = new Set<string>([
    ...CATEGORIES.filter((category) => !categories.includes(category)),
    ...failedCategories.map((f) => f.category),
  ]);
  if (unread.size > 0 && lastSuccessfulScrapedAt) {
    // Un écran peut avoir été lu sur la page Mac alors que la page Accessoires ne l'a pas été.
    const read = new Set(scraped.map((product) => product.partNumber));
    const stillAvailable = existing.filter(
      (row) =>
        !read.has(row.partNumber) &&
        row.lastSeen === lastSuccessfulScrapedAt &&
        unread.has(resolveCategory(row.category, resolveProductLine(row.productLine, row.title) ?? ""))
    );

    for (const row of stillAvailable) {
      writes.push(db.update(products).set({ lastSeen: now }).where(eq(products.partNumber, row.partNumber)));

      const lastEntry = latestHistory.get(row.partNumber);
      if (lastEntry) {
        writes.push(
          db.update(priceHistory).set({ lastSeenAt: now }).where(eq(priceHistory.id, lastEntry.id))
        );
      }
    }
  }

  for (let index = 0; index < writes.length; index += WRITE_BATCH_SIZE) {
    const chunk = writes.slice(index, index + WRITE_BATCH_SIZE);
    await db.batch(chunk as [BatchItem<"sqlite">, ...BatchItem<"sqlite">[]]);
  }

  await db.insert(scrapeRuns).values({
    scrapedAt: now,
    totalFound,
    trackedProductCount: scraped.length,
    newProducts: newCount,
    status: "success",
    errorMessage:
      failedCategories.length > 0
        ? failedCategories.map((f) => `${f.category}: ${f.error}`).join(" | ")
        : null,
  });

  let rules: AlertRule[] = [];
  let alreadySent: Awaited<ReturnType<typeof deliverAlertNotifications>> = [];

  try {
    rules = await loadActiveAlertRules();
    alreadySent = await deliverAlertNotifications(rules, alertCandidates, now);
  } catch (error) {
    console.error("Alert delivery pipeline failed", error);
  }

  try {
    await syncFavoriteConfigsAfterScrape(now, rules, alreadySent);
  } catch (error) {
    console.error("Favorite sync pipeline failed", error);
  }

  return {
    totalFound,
    trackedProductCount: scraped.length,
    newProducts: newCount,
    scrapedAt: now,
  };
}
