import { and, asc, desc, eq } from "drizzle-orm";
import { getLineForRun, scrapeAppleNewPrices, type ScrapedNewPrice } from "./apple-new-scraper";
import { getDb } from "./db";
import { isFreshNewPrice, type NewPrice } from "./new-prices";
import { isSamePrice } from "./tracking";
import { newPriceHistory, newPrices } from "./schema";

export async function saveNewPrice(value: ScrapedNewPrice) {
  const { label, price, url, checkedAt } = value;

  await getDb()
    .insert(newPrices)
    .values(value)
    .onConflictDoUpdate({
      target: [newPrices.configKey, newPrices.seller],
      set: { label, price, url, checkedAt },
    });

  // L'historique est un complément : son échec ne doit pas faire perdre le prix courant.
  try {
    await recordNewPriceHistory(value);
  } catch (error) {
    console.error("Failed to store new price history", error);
  }
}

async function getLatestHistoryEntry(configKey: string, seller: string) {
  const [latest] = await getDb()
    .select()
    .from(newPriceHistory)
    .where(and(eq(newPriceHistory.configKey, configKey), eq(newPriceHistory.seller, seller)))
    .orderBy(desc(newPriceHistory.lastSeenAt))
    .limit(1);
  return latest;
}

async function recordNewPriceHistory({ configKey, seller, price, checkedAt }: ScrapedNewPrice) {
  const db = getDb();
  const latest = await getLatestHistoryEntry(configKey, seller);

  if (latest && isSamePrice(latest.price, price)) {
    await db
      .update(newPriceHistory)
      .set({ lastSeenAt: checkedAt })
      .where(eq(newPriceHistory.id, latest.id));
    return;
  }

  await db
    .insert(newPriceHistory)
    .values({ configKey, seller, price, firstSeenAt: checkedAt, lastSeenAt: checkedAt });
}

// Supprimer un prix corrige une erreur de saisie : elle ne doit pas rester dans l'historique.
export async function deleteNewPrice(id: number) {
  const db = getDb();
  const [deleted] = await db.delete(newPrices).where(eq(newPrices.id, id)).returning();

  if (!deleted) {
    return;
  }

  try {
    const latest = await getLatestHistoryEntry(deleted.configKey, deleted.seller);

    if (latest && isSamePrice(latest.price, deleted.price)) {
      await db.delete(newPriceHistory).where(eq(newPriceHistory.id, latest.id));
    }
  } catch (error) {
    console.error("Failed to clean new price history", error);
  }
}

export async function loadNewPrices(): Promise<NewPrice[]> {
  return getDb().select().from(newPrices).orderBy(desc(newPrices.checkedAt));
}

async function attachHistory(prices: NewPrice[]): Promise<NewPrice[]> {
  try {
    const rows = await getDb().select().from(newPriceHistory).orderBy(asc(newPriceHistory.firstSeenAt));
    return prices.map((price) => ({
      ...price,
      history: rows
        .filter((row) => row.configKey === price.configKey && row.seller === price.seller)
        .map((row) => ({ price: row.price, firstSeenAt: row.firstSeenAt, lastSeenAt: row.lastSeenAt })),
    }));
  } catch (error) {
    console.error("Failed to load new price history", error);
    return prices;
  }
}

// Les prix neufs enrichissent le catalogue : leur absence ne doit pas empêcher de l'afficher.
export async function loadFreshNewPrices() {
  try {
    const now = Date.now();
    return await attachHistory((await loadNewPrices()).filter((price) => isFreshNewPrice(price, now)));
  } catch (error) {
    console.error("Failed to load new prices", error);
    return [];
  }
}

export async function refreshAppleNewPrices(now = Date.now()) {
  const line = getLineForRun(now);
  const { prices, failed } = await scrapeAppleNewPrices(line);

  for (const price of prices) {
    await saveNewPrice(price);
  }

  return { line: line.path, saved: prices.length, failed };
}
