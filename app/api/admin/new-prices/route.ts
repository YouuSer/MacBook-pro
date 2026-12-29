import { NextResponse } from "next/server";
import { desc, eq } from "drizzle-orm";
import { requireAdminAccess } from "@/lib/admin-route";
import { toApiError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import {
  describeMachine,
  getProductMachineKey,
  parseMachineKey,
  parseRetailerPriceInput,
} from "@/lib/new-prices";
import { loadNewPrices, saveNewPrice } from "@/lib/new-prices-store";
import { buildProducts } from "@/lib/product-view";
import { products } from "@/lib/schema";

export async function GET() {
  const denied = await requireAdminAccess();

  if (denied) {
    return denied;
  }

  try {
    const [prices, rows] = await Promise.all([
      loadNewPrices(),
      getDb().select().from(products).where(eq(products.category, "mac")).orderBy(desc(products.lastSeen)),
    ]);
    // Configs reconditionnées connues, et configs neuves d'Apple : elles servent de génération suivante.
    const keys = new Set([
      ...buildProducts({ rows, historyRows: [], successfulRuns: [] }).flatMap(
        (product) => getProductMachineKey(product) ?? []
      ),
      ...prices.map((price) => price.configKey),
    ]);
    const configs = [...keys]
      .flatMap((configKey) => {
        const spec = parseMachineKey(configKey);
        return spec ? [{ configKey, label: describeMachine(spec) }] : [];
      })
      .sort((a, b) => a.label.localeCompare(b.label, "fr", { numeric: true }));

    return NextResponse.json({ prices, configs });
  } catch (error) {
    return NextResponse.json(toApiError(error, "ADMIN_NEW_PRICES_LOAD_FAILED"), { status: 500 });
  }
}

export async function POST(request: Request) {
  const denied = await requireAdminAccess();

  if (denied) {
    return denied;
  }

  try {
    const input = parseRetailerPriceInput(await request.json());
    await saveNewPrice({ ...input, checkedAt: new Date().toISOString() });
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(toApiError(error, "ADMIN_NEW_PRICES_SAVE_FAILED"), { status: 400 });
  }
}
