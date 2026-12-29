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

export interface RankedMac {
  chip: string;
  cpuCores: string;
  gpuCores: string;
  memory: string;
  storage: string;
  nano?: boolean;
  reason: string;
}

// Classement personnel des MacBook Pro 14", en stock ou non, du meilleur choix au dernier recours.
export const RANKING: RankedMac[] = [
  {
    chip: "M5", cpuCores: "10", gpuCores: "10", memory: "32GB", storage: "1TB",
    reason: "Le meilleur équilibre pour toi : autant de mémoire que ton Mac actuel, deux fois plus de stockage, et de quoi développer, automatiser et débuter sur Blender.",
  },
  {
    chip: "M5", cpuCores: "10", gpuCores: "10", memory: "32GB", storage: "1TB", nano: true,
    reason: "Le même Mac avec un écran antireflet. Le supplément ne se justifie que si tu travailles en pleine lumière.",
  },
  {
    chip: "M5 Pro", cpuCores: "15", gpuCores: "16", memory: "24GB", storage: "1TB",
    reason: "Plus rapide pour la 3D, mais 8 Go de moins que ton Mac actuel. À choisir si Blender passe avant les LLM locaux.",
  },
  {
    chip: "M5", cpuCores: "10", gpuCores: "10", memory: "24GB", storage: "1TB",
    reason: "Le plan B économique. Suffisant pour coder, vite limité pour les LLM locaux.",
  },
  {
    chip: "M4 Pro", cpuCores: "12", gpuCores: "16", memory: "48GB", storage: "1TB",
    reason: "Le plus à l'aise avec les LLM locaux grâce à ses 48 Go. Ce serait le premier choix s'il redescendait sous ton budget.",
  },
  {
    chip: "M5", cpuCores: "10", gpuCores: "10", memory: "32GB", storage: "2TB",
    reason: "Notre premier choix avec 2 To. Un disque externe coûte moins cher que la différence.",
  },
];
