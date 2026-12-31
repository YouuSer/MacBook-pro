import { NextResponse } from "next/server";
import { toApiError } from "@/lib/api-error";
import { loadCatalog } from "@/lib/catalog-data";

export const dynamic = "force-dynamic";

// Offres épuisées, que la page d'accueil charge après son affichage.
export async function GET() {
  try {
    return NextResponse.json((await loadCatalog()).expired);
  } catch (error) {
    console.error("Failed to load expired products", error);
    return NextResponse.json(toApiError(error, "PRODUCTS_LOAD_FAILED"), { status: 500 });
  }
}
