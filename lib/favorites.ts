import type { AlertChannelType } from "./alerts";
import {
  getCategoryForProductLine,
  normalizeAppleText,
  normalizeProductLine,
  normalizeScreenSize,
  parseCoreCounts,
  resolveProductLine,
  type ProductLine,
} from "./product-catalog";
import { formatCapacity } from "./product-display";
import { normalizeFilterTextValue } from "./product-filters";

const PRICE_EPSILON = 0.001;

export const FAVORITE_STATES = ["available", "unavailable"] as const;
export const FAVORITE_EVENT_TYPES = [
  "reappearance",
  "expiration",
  "price_drop",
] as const;
export const FAVORITE_DELIVERY_STATUSES = ["success", "error"] as const;

export type FavoriteState = (typeof FAVORITE_STATES)[number];
export type FavoriteEventType = (typeof FAVORITE_EVENT_TYPES)[number];
export type FavoriteDeliveryStatus = (typeof FAVORITE_DELIVERY_STATUSES)[number];

export interface FavoriteConfigMatchable {
  title: string;
  partNumber: string;
  productLine: ProductLine;
  chip: string;
  screenSize: string;
  memory: string;
  storage: string;
  color: string;
  releaseYear: string;
  cpuCores?: string;
  gpuCores?: string;
}

export interface FavoriteProductMatch extends FavoriteConfigMatchable {
  currentPrice: number;
  lastSeen: string;
  productUrl: string;
  imageUrl: string;
}

export interface FavoriteTrackedProductRow {
  partNumber: string;
  title: string;
  currentPrice: number;
  productLine: string | null;
  chip: string | null;
  screenSize: string | null;
  memory: string | null;
  storage: string | null;
  color: string | null;
  releaseYear: string | null;
  productUrl: string | null;
  imageUrl: string | null;
  lastSeen: string;
}

export interface FavoriteConfigIdentity {
  configKey: string;
  label: string;
  cpuCores: string;
  gpuCores: string;
  hasNanoTexture: boolean;
}

export interface FavoriteTransitionState {
  currentState: FavoriteState;
  bestCurrentPrice: number | null;
  sourcePartNumber: string;
  label: string;
}

export interface FavoriteEventCandidate {
  favoriteId: number;
  eventType: FavoriteEventType;
  partNumber: string;
  productTitle: string;
  currentPrice: number | null;
  previousPrice: number | null;
  productUrl: string | null;
  imageUrl: string | null;
}

function normalizeFavoriteText(value: string) {
  return normalizeFilterTextValue(normalizeAppleText(value));
}

// Ce qu'Apple n'écrit que dans le titre et qui change pourtant le prix : modèle et support des
// écrans et accessoires, réseau des iPad, carte Ethernet des Mac de bureau, capacité des Apple TV.
function getTitleVariant(productLine: string, title: string, storage: string) {
  const category = getCategoryForProductLine(productLine);

  if (category === "accessories") {
    return title.toLowerCase();
  }

  if (category === "ipad") {
    return /cellular/i.test(title) ? "CELLULAR" : "WIFI";
  }

  const ethernet = title.match(/(10 )?gigabit ethernet/i);
  return [
    ethernet ? (ethernet[1] ? "10GBE" : "1GBE") : "",
    storage ? "" : (title.match(/\b\d+ [GT]o\b/i)?.[0].toUpperCase() ?? ""),
  ].join("");
}

// « … - Noir sidéral » : le coloris termine toujours le titre, parfois suivi de « (déverrouillé) ».
function removeColor(title: string, color: string) {
  return color ? title.replace(/\s+-\s+[^-]+$/, "") : title;
}

function normalizeReleaseYear(value: string) {
  const normalized = normalizeAppleText(value);
  const match = normalized.match(/\d{4}/);
  return match ? match[0] : normalized;
}

export function hasNanoTexture(value: string) {
  return /nano-?textur/i.test(normalizeAppleText(value));
}

// Apple n'écrit pas la mémoire ni le stockage dans le titre des Mac : sans eux, deux favoris se confondent.
function buildLabel(title: string, { memory, storage }: Pick<FavoriteConfigMatchable, "memory" | "storage">) {
  const missing = [memory, storage]
    .map((value) => formatCapacity(value))
    .filter((value) => value && !title.toLowerCase().includes(value.toLowerCase()));
  return [title, ...missing].join(", ");
}

// Identité d'une configuration, tous coloris confondus : elle sert aux cartes, au score et aux favoris.
export function buildFavoriteConfigIdentity(
  product: FavoriteConfigMatchable
): FavoriteConfigIdentity {
  const normalizedTitle = normalizeAppleText(product.title);
  const parsedCores = parseCoreCounts(normalizedTitle);
  const cpuCores = product.cpuCores || parsedCores.cpuCores;
  const gpuCores = product.gpuCores || parsedCores.gpuCores;
  const productLine = normalizeProductLine(product.productLine) ?? product.productLine;
  const configParts = [
    productLine,
    normalizeFavoriteText(product.chip),
    normalizeScreenSize(product.screenSize),
    normalizeFavoriteText(product.memory),
    normalizeFavoriteText(product.storage),
    "",
    normalizeReleaseYear(product.releaseYear),
    cpuCores,
    gpuCores,
    hasNanoTexture(normalizedTitle) ? "NANO" : "STANDARD",
    getTitleVariant(productLine, normalizedTitle, product.storage),
  ];

  return {
    configKey: configParts.join("|"),
    label: buildLabel(removeColor(normalizedTitle, product.color), product),
    cpuCores,
    gpuCores,
    hasNanoTexture: hasNanoTexture(normalizedTitle),
  };
}

export function buildFavoriteConfigKey(product: FavoriteConfigMatchable) {
  return buildFavoriteConfigIdentity(product).configKey;
}

// Les anciennes clés commencent parfois par "air|" ou "pro|" et précisent un coloris, désormais ignoré.
export function normalizeFavoriteConfigKey(configKey: string) {
  const [productLine, chip, screenSize, memory, storage, , ...rest] = configKey.split("|");
  const [releaseYear, cpuCores, gpuCores, glass, variant = ""] = rest;
  return [
    normalizeProductLine(productLine) ?? productLine,
    chip, screenSize, memory, storage, "", releaseYear, cpuCores, gpuCores, glass, variant,
  ].join("|");
}

export function matchesFavoriteConfig(
  product: FavoriteConfigMatchable,
  configKey: string
) {
  return buildFavoriteConfigKey(product) === normalizeFavoriteConfigKey(configKey);
}

export function getBestFavoriteMatch(matches: FavoriteProductMatch[]) {
  if (matches.length === 0) {
    return null;
  }

  return [...matches].sort((a, b) => {
    if (a.currentPrice !== b.currentPrice) {
      return a.currentPrice - b.currentPrice;
    }

    if (a.lastSeen !== b.lastSeen) {
      return b.lastSeen.localeCompare(a.lastSeen);
    }

    return a.partNumber.localeCompare(b.partNumber);
  })[0];
}

export function toFavoriteProductMatch(
  product: FavoriteTrackedProductRow
): FavoriteProductMatch | null {
  const productLine = resolveProductLine(product.productLine, product.title);

  if (!productLine) {
    return null;
  }

  return {
    partNumber: product.partNumber,
    title: product.title,
    currentPrice: product.currentPrice,
    productLine,
    chip: product.chip ?? "",
    screenSize: product.screenSize ?? "",
    memory: product.memory ?? "",
    storage: product.storage ?? "",
    color: product.color ?? "",
    releaseYear: product.releaseYear ?? "",
    productUrl: product.productUrl ?? "",
    imageUrl: product.imageUrl ?? "",
    lastSeen: product.lastSeen,
  };
}

export function getFavoriteStateLabel(state: FavoriteState) {
  return state === "available" ? "Disponible" : "Expiré";
}

export function getFavoriteEventLabel(eventType: FavoriteEventType) {
  if (eventType === "reappearance") {
    return "Réapparition";
  }

  if (eventType === "expiration") {
    return "Expiration";
  }

  return "Baisse de prix";
}

function formatPrice(value: number | null) {
  return value === null ? "—" : `${value.toLocaleString("fr-FR")} €`;
}

function getFavoriteDiscordColor(eventType: FavoriteEventType) {
  if (eventType === "reappearance") {
    return 0x0077ed;
  }

  if (eventType === "expiration") {
    return 0xff9500;
  }

  return 0x34c759;
}

function getFavoriteEventSummary(
  favoriteLabel: string,
  candidate: FavoriteEventCandidate
) {
  const eventLabel = getFavoriteEventLabel(candidate.eventType);

  if (candidate.eventType === "expiration") {
    return `${eventLabel}: ${favoriteLabel} n'est plus disponible`;
  }

  if (candidate.eventType === "reappearance") {
    return `${eventLabel}: ${favoriteLabel} à ${formatPrice(candidate.currentPrice)}`;
  }

  return `${eventLabel}: ${favoriteLabel} de ${formatPrice(candidate.previousPrice)} à ${formatPrice(candidate.currentPrice)}`;
}

export function buildFavoriteWebhookRequest(
  channelType: AlertChannelType,
  favoriteLabel: string,
  candidate: FavoriteEventCandidate
) {
  const eventLabel = getFavoriteEventLabel(candidate.eventType);
  const summaryText = getFavoriteEventSummary(favoriteLabel, candidate);
  const previousPriceLabel = formatPrice(candidate.previousPrice);
  const currentPriceLabel = formatPrice(candidate.currentPrice);
  const description =
    candidate.eventType === "reappearance"
      ? "Un favori est de nouveau disponible sur Apple Refurb."
      : candidate.eventType === "expiration"
        ? "Un favori n'est plus visible sur Apple Refurb."
        : "Le meilleur prix d'un favori a baissé.";

  if (channelType === "slack") {
    return {
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        text: summaryText,
        blocks: [
          {
            type: "header",
            text: {
              type: "plain_text",
              text: `${eventLabel} • Favori`,
            },
          },
          {
            type: "section",
            text: {
              type: "mrkdwn",
              text: `*${favoriteLabel}*\n${description}`,
            },
          },
          {
            type: "section",
            fields: [
              {
                type: "mrkdwn",
                text: `*Prix actuel*\n${currentPriceLabel}`,
              },
              {
                type: "mrkdwn",
                text: `*Prix précédent*\n${previousPriceLabel}`,
              },
              {
                type: "mrkdwn",
                text: `*Produit*\n${candidate.productTitle}`,
              },
              {
                type: "mrkdwn",
                text: `*Référence*\n${candidate.partNumber}`,
              },
            ],
          },
          ...(candidate.productUrl
            ? [
                {
                  type: "actions",
                  elements: [
                    {
                      type: "button",
                      text: {
                        type: "plain_text",
                        text: "Voir sur Apple",
                      },
                      url: candidate.productUrl,
                    },
                  ],
                },
              ]
            : []),
        ],
      }),
    };
  }

  return {
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      content: summaryText,
      embeds: [
        {
          title: `${eventLabel} • Favori`,
          url: candidate.productUrl ?? undefined,
          description,
          color: getFavoriteDiscordColor(candidate.eventType),
          fields: [
            {
              name: "Favori",
              value: favoriteLabel,
              inline: false,
            },
            {
              name: "Prix actuel",
              value: currentPriceLabel,
              inline: true,
            },
            {
              name: "Prix précédent",
              value: previousPriceLabel,
              inline: true,
            },
            {
              name: "Référence",
              value: candidate.partNumber,
              inline: true,
            },
          ],
          thumbnail: candidate.imageUrl
            ? { url: candidate.imageUrl }
            : undefined,
        },
      ],
    }),
  };
}

export interface FavoriteRecipient {
  webhookUrl: string;
  channelType: AlertChannelType;
}

// Un favori prévient là où les alertes actives écrivent déjà, une fois par adresse. Une adresse
// qui vient de recevoir la même offre par une alerte est écartée. Une disparition reste au journal.
export function getFavoriteRecipients(args: {
  eventType: FavoriteEventType;
  partNumbers: string[];
  rules: FavoriteRecipient[];
  alreadySent: Array<{ webhookUrl: string; partNumber: string }>;
}): FavoriteRecipient[] {
  if (args.eventType === "expiration") {
    return [];
  }

  const byUrl = new Map(args.rules.map((rule) => [rule.webhookUrl, rule]));
  return Array.from(byUrl.values()).filter(
    ({ webhookUrl }) =>
      !args.alreadySent.some(
        (sent) => sent.webhookUrl === webhookUrl && args.partNumbers.includes(sent.partNumber)
      )
  );
}

export function getFavoriteEventCandidate(args: {
  favoriteId: number;
  previous: FavoriteTransitionState;
  matches: FavoriteProductMatch[];
}) {
  const bestMatch = getBestFavoriteMatch(args.matches);
  const nextState: FavoriteState = bestMatch ? "available" : "unavailable";
  const nextBestPrice = bestMatch?.currentPrice ?? null;
  let event: FavoriteEventCandidate | null = null;

  if (args.previous.currentState !== "available" && nextState === "available") {
    event = {
      favoriteId: args.favoriteId,
      eventType: "reappearance",
      partNumber: bestMatch?.partNumber ?? args.previous.sourcePartNumber,
      productTitle: bestMatch?.title ?? args.previous.label,
      currentPrice: nextBestPrice,
      previousPrice: args.previous.bestCurrentPrice,
      productUrl: bestMatch?.productUrl ?? null,
      imageUrl: bestMatch?.imageUrl ?? null,
    };
  } else if (
    args.previous.currentState === "available" &&
    nextState === "unavailable"
  ) {
    event = {
      favoriteId: args.favoriteId,
      eventType: "expiration",
      partNumber: args.previous.sourcePartNumber,
      productTitle: args.previous.label,
      currentPrice: null,
      previousPrice: args.previous.bestCurrentPrice,
      productUrl: null,
      imageUrl: null,
    };
  } else if (
    args.previous.currentState === "available" &&
    nextState === "available" &&
    args.previous.bestCurrentPrice !== null &&
    nextBestPrice !== null &&
    nextBestPrice < args.previous.bestCurrentPrice - PRICE_EPSILON
  ) {
    event = {
      favoriteId: args.favoriteId,
      eventType: "price_drop",
      partNumber: bestMatch?.partNumber ?? args.previous.sourcePartNumber,
      productTitle: bestMatch?.title ?? args.previous.label,
      currentPrice: nextBestPrice,
      previousPrice: args.previous.bestCurrentPrice,
      productUrl: bestMatch?.productUrl ?? null,
      imageUrl: bestMatch?.imageUrl ?? null,
    };
  }

  return {
    nextState,
    nextBestPrice,
    lastMatchedAt: bestMatch?.lastSeen ?? null,
    bestMatch,
    event,
  };
}
