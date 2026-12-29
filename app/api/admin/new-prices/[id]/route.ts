import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { requireAdminAccess } from "@/lib/admin-route";
import { toApiError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { newPrices } from "@/lib/schema";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdminAccess();

  if (denied) {
    return denied;
  }

  try {
    const id = Number((await params).id);

    if (!Number.isInteger(id) || id <= 0) {
      return NextResponse.json(
        { error: "Identifiant de prix invalide.", code: "INVALID_NEW_PRICE_ID" },
        { status: 400 }
      );
    }

    await getDb().delete(newPrices).where(eq(newPrices.id, id));
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(toApiError(error, "ADMIN_NEW_PRICES_DELETE_FAILED"), { status: 500 });
  }
}
