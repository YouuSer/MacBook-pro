"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { isFreshNewPrice, RETAILERS, type NewPrice } from "@/lib/new-prices";
import { formatPrice, formatShortDate } from "@/lib/product-display";
import {
  matchConfigs,
  parseCaptureHash,
  type ConfigOption,
  type RetailerCapture,
} from "@/lib/retailer-capture";
import { BookmarkletInstall } from "./BookmarkletInstall";

interface NewPricesResponse {
  prices: NewPrice[];
  configs: ConfigOption[];
}

const FIELD_CLASS =
  "w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent-blue)]";
const LABEL_CLASS =
  "mb-2 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init });
  const payload = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(payload.error ?? "Une erreur est survenue.");
  }

  return payload;
}

function ConfigOptions({ configs }: { configs: ConfigOption[] }) {
  return configs.map((config) => (
    <option key={config.configKey} value={config.configKey}>
      {config.label}
    </option>
  ));
}

export function AdminNewPricesClient() {
  const [data, setData] = useState<NewPricesResponse>({ prices: [], configs: [] });
  const [capture, setCapture] = useState<RetailerCapture | null>(null);
  // null : pas encore choisi à la main, la configuration reconnue s'applique.
  const [chosenConfig, setChosenConfig] = useState<string | null>(null);
  const [seller, setSeller] = useState<string>(RETAILERS[0]);
  const [price, setPrice] = useState("");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async (action?: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);

    try {
      await action?.();
      setData(await request<NewPricesResponse>("/api/admin/new-prices"));
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Une erreur est survenue.");
      return false;
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    void run();
  }, [run]);

  useEffect(() => {
    const captured = parseCaptureHash(window.location.hash);

    if (!captured) {
      return;
    }

    setCapture(captured);
    setSeller(captured.seller);
    setPrice(captured.price);
    setUrl(captured.url);
    // Un rechargement ne doit pas préremplir une seconde fois.
    window.history.replaceState(null, "", window.location.pathname);
  }, []);

  const match = useMemo(
    () => (capture ? matchConfigs(capture.title, data.configs) : null),
    [capture, data.configs]
  );
  const configKey = chosenConfig ?? match?.selected ?? "";

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const saved = await run(() =>
      request("/api/admin/new-prices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ configKey, seller, price: price.replace(",", "."), url }),
      })
    );

    if (saved) {
      setPrice("");
      setUrl("");
      setChosenConfig(null);
      setCapture(null);
    }
  }

  const retailerPrices = data.prices.filter((entry) => entry.seller !== "Apple");
  const now = Date.now();

  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)]">
      <h2 className="text-lg font-semibold text-[var(--fg)]">Prix neufs des revendeurs</h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        Les prix Apple sont relevés automatiquement. Ajoutez ici ceux des revendeurs : ils comptent
        dans le verdict pendant 7 jours.
      </p>

      <BookmarkletInstall />

      {capture && (
        <div role="status" className="mt-4 rounded-2xl border border-[var(--border)] px-4 py-3 text-sm">
          <p className="font-medium text-[var(--fg)]">Fiche {capture.seller} reprise, à vérifier</p>
          {capture.title && <p className="mt-1 break-words text-[var(--text-secondary)]">{capture.title}</p>}
          {capture.warning && <p className="mt-1 text-[var(--badge-top-fg)]">{capture.warning}</p>}
          {data.configs.length > 0 && !configKey && (
            <p className="mt-1 text-[var(--badge-top-fg)]">
              Configuration non reconnue avec certitude : choisissez-la dans la liste.
            </p>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 rounded-2xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}

      <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 grid gap-4 md:grid-cols-2">
        <label className="block md:col-span-2">
          <span className={LABEL_CLASS}>Configuration</span>
          <select required value={configKey} onChange={(event) => setChosenConfig(event.target.value)} className={FIELD_CLASS}>
            <option value="">Choisir un Mac</option>
            {match && match.candidates.length > 0 && (
              <optgroup label="Compatibles avec la fiche">
                <ConfigOptions configs={match.candidates} />
              </optgroup>
            )}
            <optgroup label="Toutes les configurations">
              <ConfigOptions
                configs={data.configs.filter((config) => !match?.candidates.includes(config))}
              />
            </optgroup>
          </select>
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Vendeur</span>
          <select value={seller} onChange={(event) => setSeller(event.target.value)} className={FIELD_CLASS}>
            {RETAILERS.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={LABEL_CLASS}>Prix neuf (€)</span>
          <input required inputMode="decimal" value={price} onChange={(event) => setPrice(event.target.value)} placeholder="1899" className={FIELD_CLASS} />
        </label>
        <label className="block md:col-span-2">
          <span className={LABEL_CLASS}>Lien (facultatif)</span>
          <input type="url" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="https://…" className={FIELD_CLASS} />
        </label>
        <div className="flex justify-end md:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-[var(--accent-blue)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-blue-hover)] disabled:cursor-wait disabled:opacity-70"
          >
            Enregistrer le prix
          </button>
        </div>
      </form>

      {retailerPrices.length > 0 && (
        <ul className="mt-6 divide-y divide-[var(--border)]">
          {retailerPrices.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="min-w-0">
                <span className="block text-[var(--fg)]">{entry.label}</span>
                <span className="text-xs text-[var(--text-secondary)]">
                  {entry.seller} · relevé le {formatShortDate(entry.checkedAt)}
                  {!isFreshNewPrice(entry, now) && " · trop ancien, ignoré"}
                </span>
              </span>
              <span className="flex items-center gap-4">
                <span className="font-semibold tabular-nums">{formatPrice(entry.price)}</span>
                <button
                  type="button"
                  disabled={busy}
                  aria-label={`Supprimer le prix ${entry.seller} de ${entry.label}`}
                  onClick={() => void run(() => request(`/api/admin/new-prices/${entry.id}`, { method: "DELETE" }))}
                  className="text-[var(--text-secondary)] hover:text-[var(--accent-red)] disabled:opacity-60"
                >
                  Supprimer
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
