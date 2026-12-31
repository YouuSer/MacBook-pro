import { asc, desc, eq } from "drizzle-orm";
import { buildDealInsights } from "./catalog-view";
import { getDb } from "./db";
import { buildFavoriteConfigsView, buildProducts } from "./product-view";
import { favoriteConfigs, priceHistory, products, scrapeRuns } from "./schema";

// Les offres épuisées sont bien plus nombreuses que celles en stock : la page n'envoie que ces
// dernières, avec leur score déjà calculé, et le navigateur demande les autres à /api/products.
export async function loadCatalog() {
  const db = getDb();
  const [rows, historyRows, successfulRuns, favoriteRows] = await Promise.all([
    db.select().from(products).orderBy(desc(products.lastSeen)),
    db
      .select({
        partNumber: priceHistory.partNumber,
        price: priceHistory.price,
        firstSeenAt: priceHistory.firstSeenAt,
        lastSeenAt: priceHistory.lastSeenAt,
      })
      .from(priceHistory)
      .orderBy(asc(priceHistory.firstSeenAt)),
    db
      .select({ scrapedAt: scrapeRuns.scrapedAt })
      .from(scrapeRuns)
      .where(eq(scrapeRuns.status, "success"))
      .orderBy(desc(scrapeRuns.scrapedAt))
      .limit(60),
    db.select().from(favoriteConfigs).orderBy(desc(favoriteConfigs.updatedAt)),
  ]);

  const lastScrapedAt = successfulRuns[0]?.scrapedAt ?? null;
  const all = buildProducts({ rows, historyRows, successfulRuns, favoriteRows });
  const isAvailable = (lastSeen: string) => lastScrapedAt === null || lastSeen === lastScrapedAt;
  const available = all.filter((product) => isAvailable(product.lastSeen));

  return {
    available,
    expired: all.filter((product) => !isAvailable(product.lastSeen)),
    dealInsights: buildDealInsights(available, all),
    favorites: buildFavoriteConfigsView({
      favorites: favoriteRows,
      productRows: rows,
      currentScrapedAt: lastScrapedAt,
    }),
    lastScrapedAt,
  };
}
