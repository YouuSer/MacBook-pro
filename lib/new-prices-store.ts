import { desc } from "drizzle-orm";
import { getLineForRun, scrapeAppleNewPrices, type ScrapedNewPrice } from "./apple-new-scraper";
import { getDb } from "./db";
import { isFreshNewPrice, type NewPrice } from "./new-prices";
import { newPrices } from "./schema";

export async function saveNewPrice(value: ScrapedNewPrice) {
  const { label, price, url, checkedAt } = value;

  await getDb()
    .insert(newPrices)
    .values(value)
    .onConflictDoUpdate({
      target: [newPrices.configKey, newPrices.seller],
      set: { label, price, url, checkedAt },
    });
}

export async function loadNewPrices(): Promise<NewPrice[]> {
  return getDb().select().from(newPrices).orderBy(desc(newPrices.checkedAt));
}

// Les prix neufs enrichissent le catalogue : leur absence ne doit pas empêcher de l'afficher.
export async function loadFreshNewPrices() {
  try {
    const now = Date.now();
    return (await loadNewPrices()).filter((price) => isFreshNewPrice(price, now));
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
