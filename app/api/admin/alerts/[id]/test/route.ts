import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { requireAdminAccess } from "@/lib/admin-route";
import { toApiError } from "@/lib/api-error";
import { getDb } from "@/lib/db";
import { sendNotice } from "@/lib/scan-health";
import { alertRules } from "@/lib/schema";

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireAdminAccess();

  if (denied) {
    return denied;
  }

  try {
    const id = Number((await params).id);
    const [rule] = Number.isInteger(id)
      ? await getDb().select().from(alertRules).where(eq(alertRules.id, id)).limit(1)
      : [];

    if (!rule) {
      return NextResponse.json(
        { error: "Règle introuvable.", code: "RULE_NOT_FOUND" },
        { status: 404 }
      );
    }

    await sendNotice(
      rule.webhookUrl,
      rule.channelType,
      `Test réussi : l'alerte « ${rule.name} » arrivera ici.`
    );
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(toApiError(error, "ADMIN_ALERTS_TEST_FAILED"), { status: 502 });
  }
}
