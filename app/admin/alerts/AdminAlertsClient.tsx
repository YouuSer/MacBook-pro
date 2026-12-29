"use client";

import { useEffect, useState, useTransition } from "react";
import {
  ALERT_TRIGGER_TYPES,
  getDefaultAlertRuleValues,
  getProductLineLabelForAlert,
  type AlertDelivery,
  type AlertRule,
  type AlertRuleValues,
  type AlertTrigger,
} from "@/lib/alerts";
import {
  formatScreenSize,
  getCategoryDefinition,
  type Category,
  type ProductLine,
} from "@/lib/product-catalog";
import { parseMaxPrice, type ProductFilterOptions } from "@/lib/product-filters";
import { getFavoriteEventLabel } from "@/lib/favorites";
import type { FavoriteConfig, FavoriteEvent } from "@/lib/types";
import { WATCHLIST } from "@/lib/watchlist";
import { FollowedConfigs } from "./FollowedConfigs";
import { WatchlistAlert } from "./WatchlistAlert";

interface AdminAlertsResponse {
  rules: AlertRule[];
  options: ProductFilterOptions;
  deliveries: AlertDelivery[];
}

interface AdminFavoritesResponse {
  favorites: FavoriteConfig[];
  events: FavoriteEvent[];
}

interface JournalEntry {
  key: string;
  createdAt: string;
  source: string;
  event: string;
  product: string;
  status: "success" | "error" | null;
  detail: string;
}

function buildJournal(deliveries: AlertDelivery[], events: FavoriteEvent[]): JournalEntry[] {
  return [
    ...deliveries.map((delivery) => ({
      key: `alert-${delivery.id}`,
      createdAt: delivery.createdAt,
      source: delivery.ruleName,
      event: delivery.eventType === "new_match" ? "Nouveau match" : "Baisse de prix",
      product: delivery.productTitle,
      status: delivery.status,
      detail: delivery.status === "success" ? "Envoyé" : delivery.errorMessage ?? "Erreur",
    })),
    ...events.map((event) => ({
      key: `favorite-${event.id}`,
      createdAt: event.createdAt,
      source: "Favori",
      event: getFavoriteEventLabel(event.eventType),
      product: event.productTitle,
      status: event.deliveryStatus,
      detail:
        event.deliveryStatus === "success"
          ? "Envoyé"
          : event.deliveryStatus === "error"
            ? event.deliveryError ?? "Erreur"
            : "Non envoyé",
    })),
  ].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function formatChipLabel(value: string) {
  return value.replace(/\bPRO\b/g, "Pro");
}

function SectionCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)]">
      <div className="mb-5">
        <h2 className="text-lg font-semibold text-[var(--fg)]">{title}</h2>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{description}</p>
      </div>
      {children}
    </section>
  );
}

function TriggerCheckbox({
  trigger,
  selected,
  onToggle,
}: {
  trigger: AlertTrigger;
  selected: boolean;
  onToggle: (trigger: AlertTrigger) => void;
}) {
  const label = trigger === "new_match" ? "Nouveau match" : "Baisse de prix";

  return (
    <label className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] px-3 py-2 text-sm text-[var(--fg)]">
      <input
        type="checkbox"
        checked={selected}
        onChange={() => onToggle(trigger)}
      />
      {label}
    </label>
  );
}

function OptionPills({
  options,
  selected,
  onToggle,
  renderLabel,
}: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  renderLabel?: (value: string) => string;
}) {
  if (options.length === 0) {
    return (
      <p className="text-sm text-[var(--text-tertiary)]">
        Aucune option détectée pour le moment.
      </p>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {options.map((option) => {
        const active = selected.includes(option);

        return (
          <button
            key={option}
            type="button"
            onClick={() => onToggle(option)}
            className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${
              active
                ? "border-[var(--accent-blue)] bg-[var(--accent-blue)]/10 text-[var(--accent-blue)]"
                : "border-[var(--border)] text-[var(--fg)] hover:border-[var(--border-hover)]"
            }`}
          >
            {renderLabel ? renderLabel(option) : option}
          </button>
        );
      })}
    </div>
  );
}

// Une valeur choisie reste visible même si aucun produit suivi ne la porte encore.
function withSelected(options: string[], selected: string[]) {
  return Array.from(new Set([...options, ...selected]));
}

function FilterGroup({
  label,
  options,
  selected,
  onToggle,
  renderLabel,
}: {
  label: string;
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
  renderLabel?: (value: string) => string;
}) {
  return (
    <div className="space-y-2">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
        {label}
      </p>
      <OptionPills
        options={withSelected(options, selected)}
        selected={selected}
        onToggle={onToggle}
        renderLabel={renderLabel}
      />
    </div>
  );
}

function ChipFilterGroup({
  options,
  selected,
  onToggle,
}: {
  options: string[];
  selected: string[];
  onToggle: (value: string) => void;
}) {
  const allOptions = withSelected(options, selected);
  const standardOptions = allOptions.filter((option) => !/\s+PRO$/i.test(option));
  const proOptions = allOptions.filter((option) => /\s+PRO$/i.test(option));

  return (
    <div className="space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
        Puce
      </p>
      {allOptions.length === 0 ? (
        <p className="text-sm text-[var(--text-tertiary)]">
          Aucune option détectée pour le moment.
        </p>
      ) : (
        <div className="space-y-3">
          <div>
            <OptionPills
              options={standardOptions}
              selected={selected}
              onToggle={onToggle}
              renderLabel={formatChipLabel}
            />
          </div>
          <div>
            <OptionPills
              options={proOptions}
              selected={selected}
              onToggle={onToggle}
              renderLabel={formatChipLabel}
            />
          </div>
        </div>
      )}
    </div>
  );
}

function toggleStringInArray(values: string[], value: string) {
  return values.includes(value)
    ? values.filter((entry) => entry !== value)
    : [...values, value];
}

function AlertRuleEditor({
  title,
  values,
  options,
  submitLabel,
  busy,
  onChange,
  onSubmit,
}: {
  title: string;
  values: AlertRuleValues;
  options: ProductFilterOptions;
  submitLabel: string;
  busy: boolean;
  onChange: (next: AlertRuleValues) => void;
  onSubmit: () => void;
}) {
  return (
    <div className="space-y-4 rounded-3xl border border-[var(--border)] bg-[var(--surface-secondary)]/50 p-4">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm font-semibold text-[var(--fg)]">{title}</p>
        <label className="inline-flex items-center gap-2 text-sm text-[var(--text-secondary)]">
          <input
            type="checkbox"
            checked={values.enabled}
            onChange={(event) =>
              onChange({ ...values, enabled: event.target.checked })
            }
          />
          Activée
        </label>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <label className="block">
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Nom
          </span>
          <input
            type="text"
            value={values.name}
            onChange={(event) =>
              onChange({ ...values, name: event.target.value })
            }
            className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent-blue)]"
            placeholder="Ex. M4 Pro 16 Go"
          />
        </label>

        <label className="block">
          <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
            Canal
          </span>
          <select
            value={values.channelType}
            onChange={(event) =>
              onChange({
                ...values,
                channelType: event.target.value as AlertRuleValues["channelType"],
              })
            }
            className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent-blue)]"
          >
            <option value="discord">Discord</option>
            <option value="slack">Slack</option>
          </select>
        </label>
      </div>

      <label className="block">
        <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          Webhook URL
        </span>
        <input
          type="url"
          value={values.webhookUrl}
          onChange={(event) =>
            onChange({ ...values, webhookUrl: event.target.value })
          }
          className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent-blue)]"
          placeholder="https://hooks.slack.com/... ou https://discord.com/api/webhooks/..."
        />
      </label>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          Déclencheurs
        </p>
        <div className="flex flex-wrap gap-2">
          {ALERT_TRIGGER_TYPES.map((trigger) => (
            <TriggerCheckbox
              key={trigger}
              trigger={trigger}
              selected={values.triggers.includes(trigger)}
              onToggle={(nextTrigger) =>
                onChange({
                  ...values,
                  triggers: toggleStringInArray(
                    values.triggers,
                    nextTrigger
                  ) as AlertTrigger[],
                })
              }
            />
          ))}
        </div>
      </div>

      <label className="block max-w-xs">
        <span className="mb-2 block text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          Budget maximum (€)
        </span>
        <input
          type="number"
          min={1}
          value={values.filters.maxPrice ?? ""}
          onChange={(event) =>
            onChange({
              ...values,
              filters: { ...values.filters, maxPrice: parseMaxPrice(event.target.value) },
            })
          }
          className="w-full rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent-blue)]"
          placeholder="Sans limite"
        />
      </label>

      <div className="grid gap-4 lg:grid-cols-2">
        <FilterGroup
          label="Catégorie"
          options={options.categories}
          selected={values.filters.categories}
          onToggle={(value) =>
            onChange({
              ...values,
              filters: {
                ...values.filters,
                categories: toggleStringInArray(values.filters.categories, value) as Category[],
              },
            })
          }
          renderLabel={(value) => getCategoryDefinition(value as Category).label}
        />
        <FilterGroup
          label="Gamme"
          options={options.productLines}
          selected={values.filters.productLines}
          onToggle={(value) =>
            onChange({
              ...values,
              filters: {
                ...values.filters,
                productLines: toggleStringInArray(
                  values.filters.productLines,
                  value
                ) as ProductLine[],
              },
            })
          }
          renderLabel={(value) => getProductLineLabelForAlert(value as ProductLine)}
        />
        <ChipFilterGroup
          options={options.chips}
          selected={values.filters.chips}
          onToggle={(value) =>
            onChange({
              ...values,
              filters: {
                ...values.filters,
                chips: toggleStringInArray(values.filters.chips, value),
              },
            })
          }
        />
        <FilterGroup
          label="RAM"
          options={options.memories}
          selected={values.filters.memories}
          onToggle={(value) =>
            onChange({
              ...values,
              filters: {
                ...values.filters,
                memories: toggleStringInArray(values.filters.memories, value),
              },
            })
          }
        />
        <FilterGroup
          label="Stockage"
          options={options.storages}
          selected={values.filters.storages}
          onToggle={(value) =>
            onChange({
              ...values,
              filters: {
                ...values.filters,
                storages: toggleStringInArray(values.filters.storages, value),
              },
            })
          }
        />
        <div className="lg:col-span-2">
          <FilterGroup
            label="Écran"
            options={options.screenSizes}
            selected={values.filters.screenSizes}
            onToggle={(value) =>
              onChange({
                ...values,
                filters: {
                  ...values.filters,
                  screenSizes: toggleStringInArray(
                    values.filters.screenSizes,
                    value
                  ),
                },
              })
            }
            renderLabel={(value) => formatScreenSize(value) ?? value}
          />
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={onSubmit}
          disabled={busy}
          className="inline-flex items-center justify-center rounded-full bg-[var(--accent-blue)] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-blue-hover)] disabled:cursor-wait disabled:opacity-70"
        >
          {busy ? "Enregistrement..." : submitLabel}
        </button>
      </div>
    </div>
  );
}

export function AdminAlertsClient() {
  const [rules, setRules] = useState<AlertRule[]>([]);
  const [options, setOptions] = useState<ProductFilterOptions>({
    categories: [],
    productLines: [],
    chips: [],
    memories: [],
    storages: [],
    screenSizes: [],
  });
  const [deliveries, setDeliveries] = useState<AlertDelivery[]>([]);
  const [favorites, setFavorites] = useState<FavoriteConfig[]>([]);
  const [favoriteEvents, setFavoriteEvents] = useState<FavoriteEvent[]>([]);
  const [removingFavoriteId, setRemovingFavoriteId] = useState<number | null>(null);
  const [draft, setDraft] = useState<AlertRuleValues>(getDefaultAlertRuleValues());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingRuleId, setSavingRuleId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const [isLoggingOut, startLogoutTransition] = useTransition();

  async function loadData() {
    setLoading(true);
    setError(null);

    try {
      const [response, favoritesResponse] = await Promise.all([
        fetch("/api/admin/alerts", { cache: "no-store" }),
        fetch("/api/admin/favorites", { cache: "no-store" }),
      ]);
      const payload = (await response.json()) as
        | AdminAlertsResponse
        | { error?: string; code?: string };

      if (!response.ok || !("rules" in payload)) {
        const message = "error" in payload ? payload.error : undefined;
        throw new Error(message ?? "Chargement impossible.");
      }

      setRules(payload.rules);
      setOptions(payload.options);
      setDeliveries(payload.deliveries);

      const favoritesPayload = (await favoritesResponse.json()) as
        | AdminFavoritesResponse
        | { error?: string };

      if (!favoritesResponse.ok || !("favorites" in favoritesPayload)) {
        const message = "error" in favoritesPayload ? favoritesPayload.error : undefined;
        throw new Error(message ?? "Chargement des favoris impossible.");
      }

      setFavorites(favoritesPayload.favorites);
      setFavoriteEvents(favoritesPayload.events);
    } catch (loadError) {
      const message =
        loadError instanceof Error ? loadError.message : "Chargement impossible.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadData();
  }, []);

  // Renvoie la règle créée, ou null si l'enregistrement a échoué.
  async function createRule(values: AlertRuleValues) {
    setCreating(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch("/api/admin/alerts", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });
      const payload = (await response.json()) as
        | { rule?: AlertRule; error?: string }
        | undefined;

      if (!response.ok || !payload?.rule) {
        throw new Error(payload?.error ?? "Création impossible.");
      }

      await loadData();
      return payload.rule;
    } catch (saveError) {
      const message =
        saveError instanceof Error ? saveError.message : "Création impossible.";
      setError(message);
      return null;
    } finally {
      setCreating(false);
    }
  }

  async function createDraft() {
    if (await createRule(draft)) {
      setDraft(getDefaultAlertRuleValues());
    }
  }

  async function testRule(ruleId: number) {
    setCreating(true);
    setError(null);
    setNotice(null);

    try {
      const response = await fetch(`/api/admin/alerts/${ruleId}/test`, { method: "POST" });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Envoi impossible.");
      }

      setNotice("Message de test envoyé. Vérifiez qu'il est bien arrivé.");
    } catch (testError) {
      const detail = testError instanceof Error ? testError.message : "Envoi impossible.";
      setError(`L'alerte est enregistrée, mais le test a échoué. ${detail}`);
    } finally {
      setCreating(false);
    }
  }

  async function activateWatchlist(values: AlertRuleValues) {
    const rule = await createRule(values);

    if (rule) {
      await testRule(rule.id);
    }
  }

  async function saveRule(rule: AlertRule) {
    setSavingRuleId(rule.id);
    setError(null);

    try {
      const response = await fetch(`/api/admin/alerts/${rule.id}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: rule.name,
          enabled: rule.enabled,
          channelType: rule.channelType,
          webhookUrl: rule.webhookUrl,
          triggers: rule.triggers,
          filters: rule.filters,
        }),
      });
      const payload = (await response.json()) as
        | { rule?: AlertRule; error?: string }
        | undefined;

      if (!response.ok || !payload?.rule) {
        throw new Error(payload?.error ?? "Enregistrement impossible.");
      }

      setRules((current) =>
        current.map((entry) => (entry.id === payload.rule?.id ? payload.rule : entry))
      );
      await loadData();
    } catch (saveError) {
      const message =
        saveError instanceof Error
          ? saveError.message
          : "Enregistrement impossible.";
      setError(message);
    } finally {
      setSavingRuleId(null);
    }
  }

  async function removeFavorite(favoriteId: number) {
    setRemovingFavoriteId(favoriteId);
    setError(null);

    try {
      const response = await fetch(`/api/admin/favorites/${favoriteId}`, { method: "DELETE" });
      const payload = (await response.json()) as { error?: string };

      if (!response.ok) {
        throw new Error(payload.error ?? "Suppression impossible.");
      }

      await loadData();
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : "Suppression impossible.");
    } finally {
      setRemovingFavoriteId(null);
    }
  }

  const journal = buildJournal(deliveries, favoriteEvents);

  async function logout() {
    await fetch("/api/admin/session", { method: "DELETE" });
    startLogoutTransition(() => {
      window.location.reload();
    });
  }

  function updateRule(ruleId: number, next: AlertRuleValues) {
    setRules((current) =>
      current.map((rule) =>
        rule.id === ruleId ? { ...rule, ...next } : rule
      )
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div className="text-sm text-[var(--text-secondary)]">
          {rules.length} règle{rules.length !== 1 ? "s" : ""} configurée
          {rules.length !== 1 ? "s" : ""}
        </div>
        <button
          type="button"
          onClick={logout}
          disabled={isLoggingOut}
          className="rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--fg)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-wait disabled:opacity-70"
        >
          {isLoggingOut ? "Déconnexion..." : "Se déconnecter"}
        </button>
      </div>

      {error && (
        <div className="rounded-2xl border border-red-500/20 bg-red-500/8 px-4 py-3 text-sm text-red-600 dark:text-red-400">
          {error}
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-2xl border border-[var(--border)] px-4 py-3 text-sm text-[var(--fg)]">
          {notice}
        </p>
      )}

      {(!loading || rules.length > 0) && (
        <WatchlistAlert
          rule={rules.find((rule) => rule.name === WATCHLIST.name)}
          busy={creating}
          onActivate={activateWatchlist}
          onTest={testRule}
        />
      )}

      {(!loading || favorites.length > 0) && (
        <FollowedConfigs
          favorites={favorites}
          hasActiveAlert={rules.some((rule) => rule.enabled)}
          removingId={removingFavoriteId}
          onRemove={(favoriteId) => void removeFavorite(favoriteId)}
        />
      )}

      <SectionCard
        title="Nouvelle règle"
        description="Les filtres laissés vides correspondent à tous les produits."
      >
        <AlertRuleEditor
          title="Créer une règle"
          values={draft}
          options={options}
          submitLabel="Créer la règle"
          busy={creating}
          onChange={setDraft}
          onSubmit={createDraft}
        />
      </SectionCard>

      <SectionCard
        title="Règles existantes"
        description="Modifiez les déclencheurs, le canal ou les filtres, puis enregistrez."
      >
        {loading ? (
          <p className="text-sm text-[var(--text-secondary)]">Chargement...</p>
        ) : rules.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Aucune règle pour le moment.
          </p>
        ) : (
          <div className="space-y-4">
            {rules.map((rule) => (
              <AlertRuleEditor
                key={rule.id}
                title={rule.name || `Règle #${rule.id}`}
                values={rule}
                options={options}
                submitLabel="Enregistrer"
                busy={savingRuleId === rule.id}
                onChange={(next) => updateRule(rule.id, next)}
                onSubmit={() => saveRule(rule)}
              />
            ))}
          </div>
        )}
      </SectionCard>

      <SectionCard
        title="Journal"
        description="Derniers événements des alertes et des favoris, avec leur envoi."
      >
        {journal.length === 0 ? (
          <p className="text-sm text-[var(--text-secondary)]">
            Aucun événement enregistré pour le moment.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-[var(--border)]">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="bg-[var(--surface-secondary)]">
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Date
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Origine
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Événement
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Produit
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                    Statut
                  </th>
                </tr>
              </thead>
              <tbody>
                {journal.map((entry, index) => (
                  <tr
                    key={entry.key}
                    className={index % 2 === 0 ? "" : "bg-[var(--surface-secondary)]/50"}
                  >
                    <td className="px-4 py-3 text-xs text-[var(--fg)]">
                      {new Date(entry.createdAt).toLocaleString("fr-FR", {
                        timeZone: "Europe/Paris",
                      })}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--fg)]">
                      {entry.source}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--fg)]">
                      {entry.event}
                    </td>
                    <td className="px-4 py-3 text-xs text-[var(--fg)]">
                      {entry.product}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <span
                        className={
                          entry.status === "success"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : entry.status === "error"
                              ? "text-red-600 dark:text-red-400"
                              : "text-[var(--text-secondary)]"
                        }
                      >
                        {entry.detail}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </SectionCard>
    </div>
  );
}
