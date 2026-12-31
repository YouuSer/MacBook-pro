import { rmSync } from "node:fs";
import { generateSQLiteDrizzleJson, generateSQLiteMigration } from "drizzle-kit/api";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { serializeAlertRuleValues } from "../lib/alerts";
import { buildFavoriteConfigIdentity } from "../lib/favorites";
import { getDb, inspectDbConfig } from "../lib/db";
import { deleteNewPrice, loadFreshNewPrices, loadNewPrices, saveNewPrice } from "../lib/new-prices-store";
import { checkScanHealth } from "../lib/scan-health";
import * as schema from "../lib/schema";
import { alertDeliveries, alertRules, favoriteConfigs, favoriteEvents, newPriceHistory, priceHistory, products, scrapeRuns } from "../lib/schema";
import { runScheduledScan } from "../lib/scrape-job";
import { buildWatchlistRule } from "../lib/watchlist";

// lib/db lit le chemin de la base à l'import : il doit être fixé avant, sinon le test viserait local.db.
const directory = await vi.hoisted(async () => {
  const { mkdtempSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const directory = mkdtempSync(`${tmpdir()}/refurb-`);
  process.env.LOCAL_DB_PATH = `${directory}/test.db`;
  delete process.env.TURSO_DATABASE_URL;
  delete process.env.TURSO_AUTH_TOKEN;
  return directory;
});

const WEBHOOK = "https://discord.com/api/webhooks/1/test";

function tile(partNumber: string, title: string, price: number, dimensions: Record<string, string>) {
  return {
    partNumber,
    title,
    price: { currentPrice: { raw_amount: String(price) }, originalProductAmount: price * 1.15, savings: "" },
    image: { sources: [] },
    filters: { dimensions },
    productDetailsUrl: `/fr/shop/product/${partNumber}`,
  };
}

const target = tile("TARGET", "MacBook Pro 14 pouces reconditionné avec puce Apple M5", 2229, {
  refurbClearModel: "macbookpro", tsMemorySize: "32gb", dimensionCapacity: "1tb", dimensionScreensize: "14inch",
});
const other = tile("OTHER", "MacBook Air 13 pouces reconditionné avec puce Apple M4", 999, {
  refurbClearModel: "macbookair", tsMemorySize: "16gb", dimensionCapacity: "256gb", dimensionScreensize: "13inch",
});
const phone = tile("PHONE", "iPhone 16 128 Go reconditionné", 699, { refurbClearModel: "iphone16", dimensionCapacity: "128gb" });

const display = tile("DISPLAY", "Studio Display reconditionné", 1569, { refurbClearModel: "display" });

let macTiles: unknown[] = [];
let accessoryTiles: unknown[] = [];
let appleDown = false;
let requested: string[] = [];
let messages: string[] = [];

function at(time: string) {
  vi.setSystemTime(new Date(`2026-12-29T${time}:00.000Z`));
  return runScheduledScan();
}

async function lastSeen(partNumber: string) {
  const rows = await getDb().select().from(products);
  return rows.find((row) => row.partNumber === partNumber)?.lastSeen.slice(11, 16);
}

beforeAll(async () => {
  if (inspectDbConfig().target !== `${directory}/test.db`) {
    throw new Error("Le test ne vise pas la base temporaire.");
  }

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url === WEBHOOK) {
      messages.push((JSON.parse(String(init?.body)) as { content: string }).content);
      return new Response(null, { status: 204 });
    }

    const page = String(url).split("/").pop()!;
    requested.push(page);
    if (appleDown) return new Response("", { status: 503 });
    const tiles = page === "mac" ? macTiles : page === "iphone" ? [phone] : page === "accessories" ? accessoryTiles : [];
    return new Response(`<script>window.REFURB_GRID_BOOTSTRAP = ${JSON.stringify({ tiles })};</script>`);
  });

  const statements = await generateSQLiteMigration(
    await generateSQLiteDrizzleJson({}),
    await generateSQLiteDrizzleJson({ ...schema })
  );
  for (const statement of statements) {
    await getDb().run(sql.raw(statement));
  }
});

beforeEach(() => {
  requested = [];
  messages = [];
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  rmSync(directory, { recursive: true, force: true });
});

// Un seul scénario suivi dans le temps : chaque étape part de l'état laissé par la précédente.
describe("suivi de bout en bout", () => {
  it("ne lit pas les Mac entre deux scans complets si rien n'est surveillé", async () => {
    macTiles = [other];
    await at("08:00");
    expect(requested).toContain("iphone");
    requested = [];
    expect(await at("08:10")).toBeNull();
    expect(requested).toEqual([]);
  });

  it("prévient dès le scan rapproché, sans faire expirer les autres catégories", async () => {
    await getDb().insert(alertRules).values(serializeAlertRuleValues(buildWatchlistRule(WEBHOOK), "2026-12-29T08:11:00.000Z"));
    macTiles = [other, target];
    await at("08:20");
    expect(requested).toEqual(["mac"]);
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("puce Apple M5");
    expect(await lastSeen("PHONE")).toBe("08:20");
  });

  it("ignore une disparition d'un seul scan, mais signale un vrai retour", async () => {
    macTiles = [other];
    await at("08:30");
    macTiles = [other, target];
    await at("08:40");
    expect(messages).toHaveLength(0);
    macTiles = [other];
    await at("08:50");
    await at("09:30");
    macTiles = [other, target];
    await at("09:40");
    expect(messages).toHaveLength(1);
    expect(await getDb().select().from(alertDeliveries)).toHaveLength(2);
  });

  it("enregistre la panne, prévient une seule fois, puis annonce la reprise", async () => {
    appleDown = true;
    await expect(at("10:00")).rejects.toThrow("503");
    expect(await checkScanHealth()).toBe("ok");
    await expect(at("11:00")).rejects.toThrow("503");
    expect(await checkScanHealth()).toBe("outage: delivered");
    expect(await checkScanHealth()).toBe("ok");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toContain("Suivi en panne");

    appleDown = false;
    await at("11:10");
    expect(await checkScanHealth()).toBe("recovery: delivered");
    expect(await checkScanHealth()).toBe("ok");
    expect(messages).toHaveLength(2);
    const errors = (await getDb().select().from(scrapeRuns)).filter((run) => run.status === "error");
    expect(errors).toHaveLength(2);
  });

  it("traite une page Mac vide comme une panne, sans rien faire expirer", async () => {
    macTiles = [];
    await at("11:30");
    expect(await lastSeen("TARGET")).toBe("11:30");
    await expect(at("11:40")).rejects.toThrow("no Mac offers");
    vi.setSystemTime(new Date("2026-12-29T12:15:00.000Z"));
    expect(await checkScanHealth()).toBe("outage: delivered");
  });

  it("prévient d'un favori par l'alerte active, sans répéter ce qu'elle a déjà dit", async () => {
    const follow = async (partNumber: string) => {
      const row = (await getDb().select().from(products)).find((product) => product.partNumber === partNumber)!;
      const identity = buildFavoriteConfigIdentity({
        ...row, productLine: row.productLine!, chip: row.chip ?? "", screenSize: row.screenSize ?? "", memory: row.memory ?? "",
        storage: row.storage ?? "", color: row.color ?? "", releaseYear: row.releaseYear ?? "",
      });
      await getDb().insert(favoriteConfigs).values({
        configKey: identity.configKey, label: identity.label, sourcePartNumber: partNumber, currentState: "unavailable",
        createdAt: "2026-12-29T12:00:00.000Z", updatedAt: "2026-12-29T12:00:00.000Z",
      });
    };
    const filler = tile("FILLER", "Mac mini reconditionné avec puce Apple M4", 599, { refurbClearModel: "macmini", tsMemorySize: "16gb", dimensionCapacity: "256gb" });
    macTiles = [filler];
    await at("12:30");
    await at("13:30");
    await follow("OTHER");
    await follow("TARGET");
    messages = [];

    // TARGET correspond aussi à l'alerte : un seul message pour lui, un pour le favori OTHER.
    macTiles = [filler, other, target];
    await at("14:00");
    expect(messages).toHaveLength(2);
    expect(messages.filter((message) => message.includes("MacBook Air"))).toHaveLength(1);
    expect(messages.filter((message) => message.includes("MacBook Pro"))).toHaveLength(1);

    macTiles = [filler];
    await at("14:30");
    expect(messages).toHaveLength(2);
    const events = await getDb().select().from(favoriteEvents);
    expect(events.map((event) => [event.eventType, event.deliveryStatus]).sort()).toEqual([
      ["expiration", null], ["expiration", null], ["reappearance", "success"], ["reappearance", null],
    ].sort());
  });

  it("garde une période par prix neuf et oublie une saisie supprimée", async () => {
    const save = (price: number, hour: string) =>
      saveNewPrice({ configKey: "k", label: "Mac", seller: "Apple", price, url: null, checkedAt: `2026-12-29T${hour}:00:00.000Z` });
    await save(2739, "08");
    await save(2739, "11");
    await save(2599, "14");
    const history = await getDb().select().from(newPriceHistory);
    expect(history.map((row) => [row.price, row.firstSeenAt.slice(11, 13), row.lastSeenAt.slice(11, 13)])).toEqual([
      [2739, "08", "11"],
      [2599, "14", "14"],
    ]);
    vi.setSystemTime(new Date("2026-12-29T15:00:00.000Z"));
    expect((await loadFreshNewPrices())[0].history?.map((entry) => entry.price)).toEqual([2739, 2599]);
    await deleteNewPrice((await loadNewPrices())[0].id);
    expect((await getDb().select().from(newPriceHistory)).map((row) => row.price)).toEqual([2739]);
  });

  it("enregistre une seule fois un écran présent dans Mac et Accessoires", async () => {
    const history = async () =>
      (await getDb().select().from(priceHistory))
        .filter((row) => row.partNumber === "DISPLAY")
        .map((row) => [row.price, row.firstSeenAt.slice(11, 16), row.lastSeenAt.slice(11, 16)]);
    macTiles = [other, display];
    accessoryTiles = [display];
    await at("15:30");
    expect(await history()).toEqual([[1569, "15:30", "15:30"]]);

    // Entre deux scans complets, la page Mac suffit : l'ancien prix ne doit pas être prolongé.
    macTiles = [other, { ...display, price: { ...display.price, currentPrice: { raw_amount: "1499" } } }];
    await at("15:40");
    expect(await history()).toEqual([[1569, "15:30", "15:30"], [1499, "15:40", "15:40"]]);
  });
});
