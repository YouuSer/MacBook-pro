import type { Config } from "@netlify/functions";
import { refreshAppleNewPrices } from "../../lib/new-prices-store";
import { checkScanHealth } from "../../lib/scan-health";

export default async function handler() {
  // Le contrôle vit ici, hors du scan : un scan interrompu par Netlify ne peut pas se signaler.
  try {
    console.log("Scan health:", await checkScanHealth());
  } catch (error) {
    console.error("Scan health check failed:", error);
  }

  try {
    const result = await refreshAppleNewPrices();
    console.log("New prices refreshed:", result);
    return new Response(JSON.stringify({ success: true, ...result }), { status: 200 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("New prices refresh failed:", message);
    return new Response(JSON.stringify({ error: message }), { status: 500 });
  }
}

// Décalé du scan principal (à 0 et 30) : les 6 gammes sont relevées toutes les 3 heures.
export const config: Config = {
  schedule: "15,45 * * * *",
};
