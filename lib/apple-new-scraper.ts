import {
  buildMachineKey,
  describeMachine,
  parseNewMacSpec,
  type NewPrice,
} from "./new-prices";

const APPLE_URL = "https://www.apple.com";
const LINES = [
  { productLine: "macbookpro", path: "macbook-pro" },
  { productLine: "macbookair", path: "macbook-air" },
  { productLine: "imac", path: "imac" },
  { productLine: "macmini", path: "mac-mini" },
  { productLine: "macstudio", path: "mac-studio" },
  { productLine: "macbookneo", path: "macbook-neo" },
] as const;

export type AppleNewLine = (typeof LINES)[number];
export type ScrapedNewPrice = Omit<NewPrice, "id">;

// Une gamme par exécution : toutes les pages d'un coup dépasseraient la durée d'une fonction Netlify.
const ROTATION_MS = 30 * 60 * 1000;
const CONCURRENCY = 4;
const FETCH_TIMEOUT_MS = 10000;

export function getLineForRun(now: number): AppleNewLine {
  return LINES[Math.floor(now / ROTATION_MS) % LINES.length];
}

// Une seule URL par configuration : le prix ne dépend pas de la couleur.
export function extractConfigUrls(line: AppleNewLine, html: string) {
  const pattern = new RegExp(`/fr/shop/buy-mac/${line.path}/[^"\\\\?<>&\\s]+`, "g");
  const urlByKey = new Map<string, string>();

  for (const [path] of html.matchAll(pattern)) {
    let decoded: string;

    try {
      decoded = decodeURIComponent(path);
    } catch {
      continue;
    }

    const key = buildMachineKey(parseNewMacSpec(line.productLine, decoded));

    if (key && !urlByKey.has(key)) {
      urlByKey.set(key, APPLE_URL + encodeURI(decoded));
    }
  }

  return [...urlByKey.values()];
}

export function parseConfigPage(line: AppleNewLine, html: string) {
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    let data: { "@type"?: string; name?: string; offers?: Array<{ price?: number; priceCurrency?: string }> };

    try {
      data = JSON.parse(json);
    } catch {
      continue;
    }

    const offer = data.offers?.[0];

    if (data["@type"] !== "Product" || !data.name || !offer?.price || offer.priceCurrency !== "EUR") {
      continue;
    }

    const spec = parseNewMacSpec(line.productLine, data.name);
    const configKey = buildMachineKey(spec);

    if (configKey) {
      return { configKey, label: describeMachine(spec), price: offer.price };
    }
  }

  return null;
}

async function fetchPage(url: string) {
  const response = await fetch(url, {
    headers: { "User-Agent": "Mozilla/5.0 (Macintosh)", "Accept-Language": "fr-FR,fr;q=0.9" },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Apple returned ${response.status} for ${url}`);
  }

  return response.text();
}

export async function scrapeAppleNewPrices(line: AppleNewLine) {
  const urls = extractConfigUrls(line, await fetchPage(`${APPLE_URL}/fr/shop/buy-mac/${line.path}`));

  if (urls.length === 0) {
    throw new Error(`Aucune configuration neuve trouvée pour ${line.path}`);
  }

  const prices: ScrapedNewPrice[] = [];
  const failed: string[] = [];

  for (let index = 0; index < urls.length; index += CONCURRENCY) {
    await Promise.all(
      urls.slice(index, index + CONCURRENCY).map(async (url) => {
        const parsed = await fetchPage(url)
          .then((html) => parseConfigPage(line, html))
          .catch(() => null);

        if (parsed) {
          prices.push({ ...parsed, seller: "Apple", url, checkedAt: new Date().toISOString() });
        } else {
          failed.push(url);
        }
      })
    );
  }

  return { prices, failed };
}
