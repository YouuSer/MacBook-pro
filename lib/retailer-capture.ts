import { parseMachineKey, type NewPriceSeller } from "./new-prices";
import { getProductLineFromTitle, normalizeAppleText, parseChip } from "./product-catalog";

const HASH_PREFIX = "#prix-neuf?";

const SELLER_BY_DOMAIN: Record<string, NewPriceSeller> = {
  "fnac.com": "Fnac",
  "darty.com": "Darty",
  "boulanger.com": "Boulanger",
  "amazon.fr": "Amazon",
};

export interface RetailerCapture {
  seller: NewPriceSeller;
  url: string;
  title: string;
  price: string;
  warning: string | null;
}

export interface ConfigOption {
  configKey: string;
  label: string;
}

// S'exécute sur la page du marchand, sans dépendance. Amazon : seul le lien est transmis, rien n'est lu dans la page.
const BOOKMARKLET_SOURCE = `(function(){
var host=location.hostname.replace(/^www\\./,'');
var known=['fnac.com','darty.com','boulanger.com','amazon.fr'];
if(known.indexOf(host)<0){alert('Ouvre d\\u2019abord la fiche d\\u2019un Mac chez Fnac, Darty, Boulanger ou Amazon.');return;}
var q=new URLSearchParams();
q.set('u',location.origin+location.pathname);
if(host!=='amazon.fr'){
var product=null;
var walk=function(n){
if(!n||typeof n!=='object'||product)return;
if(Array.isArray(n)){n.forEach(walk);return;}
if([].concat(n['@type']).indexOf('Product')>=0&&n.offers){product=n;return;}
walk(n['@graph']);walk(n.mainEntity);
};
document.querySelectorAll('script[type="application/ld+json"]').forEach(function(s){try{walk(JSON.parse(s.textContent));}catch(e){}});
var h1=document.querySelector('h1');
q.set('t',String((product&&product.name)||(h1&&h1.textContent)||document.title).trim().slice(0,300));
var offers=product?[].concat(product.offers).filter(function(o){return o&&o.price;}):[];
var offer=offers.length===1?offers[0]:null;
var meta=document.querySelector('meta[property="product:price:amount"],meta[itemprop="price"]');
var price=offer?offer.price:(offers.length===0&&meta?meta.content:'');
if(price)q.set('p',String(price));
var by=offer&&offer.seller&&(offer.seller.name||offer.seller);
if(typeof by==='string')q.set('s',by.slice(0,80));
var state=(offer&&offer.itemCondition)||(product&&product.itemCondition);
if(state)q.set('c',String(state));
}
var target=__TARGET__+q.toString();
if(!window.open(target,'_blank'))location.href=target;
})()`;

export function buildBookmarklet(origin: string) {
  const target = JSON.stringify(`${origin}/admin/alerts${HASH_PREFIX}`);
  return `javascript:${encodeURIComponent(BOOKMARKLET_SOURCE.replace("__TARGET__", () => target))}`;
}

function normalizePrice(value: string) {
  const compact = value.replace(/[\s\u00a0\u202f€]/g, "").replace(",", ".");
  return /^\d+(\.\d+)?$/.test(compact) ? compact : "";
}

export function parseCaptureHash(hash: string): RetailerCapture | null {
  if (!hash.startsWith(HASH_PREFIX)) {
    return null;
  }

  const params = new URLSearchParams(hash.slice(HASH_PREFIX.length));
  let url: URL;

  try {
    url = new URL(params.get("u") ?? "");
  } catch {
    return null;
  }

  const seller = SELLER_BY_DOMAIN[url.hostname.replace(/^www\./, "")];

  if (!seller || url.protocol !== "https:") {
    return null;
  }

  const base = { seller, url: url.href };

  if (seller === "Amazon") {
    // Le nom du produit figure souvent dans l'adresse.
    let slug = url.pathname;
    try {
      slug = decodeURIComponent(slug);
    } catch {}
    return { ...base, title: slug.replace(/[-/]/g, " ").trim(), price: "", warning: null };
  }

  const title = params.get("t") ?? "";
  const soldBy = params.get("s") ?? "";
  const price = normalizePrice(params.get("p") ?? "");
  const withoutPrice = (warning: string) => ({ ...base, title, price: "", warning });

  if (
    /refurbished|used|damaged/i.test(params.get("c") ?? "") ||
    /reconditionn|occasion|seconde main|renewed/i.test(title)
  ) {
    return withoutPrice("Cette offre semble d'occasion ou reconditionnée : son prix n'a pas été repris.");
  }

  if (soldBy && !soldBy.toLowerCase().includes(seller.toLowerCase())) {
    return withoutPrice(`Vendu par ${soldBy}, pas par ${seller} : le prix n'a pas été repris.`);
  }

  return {
    ...base,
    title,
    price,
    warning: price ? null : "Prix non trouvé sur la page : saisissez-le.",
  };
}

function uniqueOrNull(values: string[]) {
  const unique = [...new Set(values)];
  return unique.length === 1 ? unique[0] : null;
}

function parseCores(text: string) {
  const unit = "(?:c|cœurs?|coeurs?|cores?)?";
  const numberFirst = (label: string) => text.match(new RegExp(`\\b(\\d+)\\s?${unit}\\s?${label}\\b`, "i"))?.[1];
  const labelFirst = (label: string) => text.match(new RegExp(`\\b${label}\\s(?:de\\s)?(\\d+)\\b`, "i"))?.[1];
  // « 10 cœurs CPU » ou « CPU 10 cœurs » : le même ordre vaut pour les deux.
  const read = numberFirst("CPU") ? numberFirst : labelFirst;
  return { cpu: read("CPU") ?? null, gpu: read("GPU") ?? null };
}

function parseScreen(text: string) {
  const size =
    text.match(/\b(\d{2})(?:[.,]\d+)?\s?(?:pouces|"|''|”|″|’’)/i)?.[1] ??
    text.match(/macbook (?:pro|air) (1[3-6])\b/i)?.[1] ??
    null;
  // L'iMac « 24 pouces » mesure 23,5 pouces, parfois affichés tels quels.
  return size === "23" ? "24" : size;
}

// Ne présélectionne qu'une correspondance certaine ; sinon propose les configurations compatibles.
export function matchConfigs(title: string, configs: ConfigOption[]) {
  const text = normalizeAppleText(title);
  const productLine = getProductLineFromTitle(text);
  const chip = parseChip(text);
  const capacities = [...text.matchAll(/\b(\d+)\s?(go|gb|to|tb)\b/gi)].map(([, amount, unit]) => ({
    amount: Number(amount),
    tera: unit.toLowerCase().startsWith("t"),
  }));
  const memory = uniqueOrNull(
    capacities.filter(({ amount, tera }) => !tera && amount <= 192).map(({ amount }) => `${amount}GB`)
  );
  const storage = uniqueOrNull(
    capacities
      .filter(({ amount, tera }) => tera || amount >= 256)
      .map(({ amount, tera }) => `${amount}${tera ? "TB" : "GB"}`)
  );
  const screen = parseScreen(text);
  const nano = /nano.?textur/i.test(text);
  const cores = parseCores(text);

  if (!productLine) {
    return { candidates: [], selected: null };
  }

  const isNeo = productLine === "macbookneo";
  const compatible = configs.flatMap((config) => {
    const spec = parseMachineKey(config.configKey);
    return spec &&
      spec.productLine === productLine &&
      spec.nano === nano &&
      (!storage || spec.storage === storage) &&
      (isNeo ||
        ((!chip || spec.chip === chip) &&
          (!memory || spec.memory === memory) &&
          (!screen || !spec.screenSize || spec.screenSize === screen)))
      ? [{ config, spec }]
      : [];
  });
  const exact = compatible.filter(
    ({ spec }) =>
      isNeo ||
      ((!cores.cpu || spec.cpuCores === cores.cpu) && (!cores.gpu || spec.gpuCores === cores.gpu))
  );
  const isComplete = Boolean(storage && (isNeo || (chip && memory)));

  return {
    candidates: (exact.length > 0 ? exact : compatible).map(({ config }) => config),
    selected: isComplete && exact.length === 1 ? exact[0].config.configKey : null,
  };
}
