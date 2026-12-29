import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { scrapeRuns } from "@/lib/schema";
import { runScrapeJob } from "@/lib/scrape-job";
import { toApiError } from "@/lib/api-error";
import { hasAdminSession } from "@/lib/admin-auth";
import { hasValidCronSecret } from "@/lib/scrape-auth";

export const dynamic = "force-dynamic";

function isDevelopment() {
  return process.env.NODE_ENV === "development";
}

function unauthorized() {
  return NextResponse.json(
    { error: "Unauthorized", code: "UNAUTHORIZED" },
    { status: 401 }
  );
}

// Cron externe : secret obligatoire. Le cookie admin n'est pas accepté en GET, car un simple
// lien suffirait alors à déclencher un scan.
export async function GET(request: Request) {
  const allowed =
    isDevelopment() ||
    hasValidCronSecret(request.headers.get("authorization"), process.env.CRON_SECRET);

  return allowed ? scrape() : unauthorized();
}

// Bouton du site : réservé à la session admin.
export async function POST() {
  return isDevelopment() || (await hasAdminSession()) ? scrape() : unauthorized();
}

async function scrape() {
  try {
    const result = await runScrapeJob();
    return NextResponse.json({ success: true, ...result });
  } catch (error) {
    const apiError = toApiError(error, "SCRAPE_FAILED");

    try {
      const db = getDb();
      await db.insert(scrapeRuns).values({
        scrapedAt: new Date().toISOString(),
        status: "error",
        errorMessage: apiError.error,
      });
    } catch (logError) {
      console.error("Failed to store scrape error", logError);
    }

    return NextResponse.json(apiError, { status: 500 });
  }
}
