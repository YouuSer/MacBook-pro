import { rmSync } from "node:fs";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadCatalog } from "../lib/catalog-data";
import { getDb, inspectDbConfig } from "../lib/db";
import * as schema from "../lib/schema";

// lib/db lit le chemin de la base à l'import : il doit être fixé avant, sinon le test viserait local.db.
const directory = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const directory = mkdtempSync(`${tmpdir()}/refurb-catalog-`);
  process.env.LOCAL_DB_PATH = `${directory}/test.db`;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  return directory;
});

const BEFORE = "2026-12-20T08:00:00.000Z";
const NOW = "2026-12-29T08:00:00.000Z";

function row(partNumber: string, currentPrice: number, color: string, lastSeen: string) {
  return {
    partNumber, currentPrice, color, lastSeen, firstSeen: BEFORE,
    title: "MacBook Air 13 pouces reconditionné avec puce Apple M4",
    originalPrice: currentPrice * 1.15, savingsPercent: 15, category: "mac", productLine: "macbookair",
    chip: "M4", screenSize: "13inch", memory: "16gb", storage: "256gb", releaseYear: "2025",
  };
}

beforeAll(async () => {
  if (inspectDbConfig().target !== `${directory}/test.db`) {
    throw new Error("Le test ne vise pas la base temporaire.");
  }
  const statements = await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson({ ...schema })
  );
  for (const statement of statements) {
    await getDb().run(sql.raw(statement));
  }
});

afterAll(() => rmSync(directory, { recursive: true, force: true }));

describe("chargement du catalogue", () => {
  it("garde tous les produits comme disponibles tant qu'aucun scan n'a réussi", async () => {
    await getDb().insert(schema.products).values([row("STOCK", 900, "silver", NOW), row("GONE", 1100, "midnight", BEFORE)]);
    const { available, expired } = await loadCatalog();
    expect([available.length, expired.length]).toEqual([2, 0]);
  });

  it("sépare les offres épuisées, mais s'en sert pour noter celles en stock", async () => {
    await getDb().insert(schema.scrapeRuns).values({ scrapedAt: NOW, status: "success" });
    const { available, expired, dealInsights } = await loadCatalog();
    expect(available.map((product) => product.partNumber)).toEqual(["STOCK"]);
    expect(expired.map((product) => product.partNumber)).toEqual(["GONE"]);
    expect([...dealInsights.keys()]).toEqual(["STOCK"]);
    // Médiane de 900 et 1100 : l'offre épuisée compte bien.
    expect(dealInsights.get("STOCK")?.configMedianPrice).toBe(1000);
  });
});
