import type { AlertRuleValues } from "./alerts";
import { createEmptyProductFilters } from "./product-filters";

// Sélection pour remplacer un MacBook Pro 16" M1 Pro 32 Go / 512 Go : développement, Blender et
// LLM local. À revoir ici quand Apple sort une nouvelle génération ou si le budget change.
export const WATCHLIST = {
  name: "Ton prochain MacBook Pro",
  maxPrice: 2500,
  filters: {
    ...createEmptyProductFilters(),
    productLines: ["macbookpro"],
    screenSizes: ["14"],
    chips: ["M5", "M6", "M4 PRO", "M5 PRO", "M6 PRO", "M4 MAX", "M5 MAX", "M6 MAX"],
    memories: ["32GB", "36GB", "48GB", "64GB"],
    storages: ["1TB", "2TB"],
    maxPrice: 2500,
  } satisfies AlertRuleValues["filters"],
  picks: [
    {
      title: "M5 · 32 Go · 1 To",
      reason: "Le choix principal : il couvre le développement, n8n et Blender, et revient régulièrement en stock.",
    },
    {
      title: "M6 · 32 Go · 1 To",
      reason: "Encore mieux si Apple le propose en reconditionné sous le budget.",
    },
    {
      title: "Pro ou Max · 36 Go et plus · 1 To",
      reason: "Peu probable : jamais sous 2 569 € entre mars et décembre 2026. À saisir s'il passe sous le budget, pour les LLM locaux et la 3D.",
    },
  ],
  excluded: "Écartés : moins de 32 Go, 512 Go de stockage, M4 simple et générations plus anciennes.",
} as const;

export function buildWatchlistRule(webhookUrl: string): AlertRuleValues {
  return {
    name: WATCHLIST.name,
    enabled: true,
    channelType: /^https:\/\/hooks\.slack\.com\//i.test(webhookUrl.trim()) ? "slack" : "discord",
    webhookUrl: webhookUrl.trim(),
    triggers: ["new_match", "price_drop"],
    filters: WATCHLIST.filters,
  };
}
