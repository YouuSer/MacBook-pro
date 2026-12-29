"use client";

import { useState, type FormEvent } from "react";
import type { AlertRule, AlertRuleValues } from "@/lib/alerts";
import { formatPrice } from "@/lib/product-display";
import { buildWatchlistRule, WATCHLIST } from "@/lib/watchlist";

const BUTTON_CLASS =
  "shrink-0 rounded-full bg-[var(--accent-blue)] px-5 py-3 text-sm font-medium text-white transition-colors hover:bg-[var(--accent-blue-hover)] disabled:cursor-wait disabled:opacity-70";

export function WatchlistAlert({
  rule,
  busy,
  onActivate,
  onTest,
}: {
  rule: AlertRule | undefined;
  busy: boolean;
  onActivate: (values: AlertRuleValues) => Promise<void>;
  onTest: (ruleId: number) => Promise<void>;
}) {
  const [webhookUrl, setWebhookUrl] = useState("");

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void onActivate(buildWatchlistRule(webhookUrl));
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)]">
      <div className="grid lg:grid-cols-[5fr_7fr]">
        <div className="flex flex-col justify-between gap-6 bg-[var(--surface-secondary)] p-6">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-[var(--fg)]">{WATCHLIST.name}</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              14 pouces, reconditionné Apple.{" "}
              {rule
                ? "Un message part dès qu'un de ces Mac revient ou baisse de prix."
                : "L'alerte est déjà réglée, il ne manque que l'adresse où la recevoir."}
            </p>
          </div>
          <p>
            <span className="block text-sm text-[var(--text-secondary)]">Budget maximum</span>
            <span className="text-3xl font-semibold tabular-nums tracking-tight text-[var(--fg)]">
              {formatPrice(rule?.filters.maxPrice ?? WATCHLIST.maxPrice)}
            </span>
          </p>
        </div>

        <div className="p-6">
          <ol className="divide-y divide-[var(--border)]">
            {WATCHLIST.picks.map((pick) => (
              <li key={pick.title} className="py-3 first:pt-0">
                <p className="text-sm font-semibold text-[var(--fg)]">{pick.title}</p>
                <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{pick.reason}</p>
              </li>
            ))}
          </ol>
          <p className="mt-2 text-xs text-[var(--text-secondary)]">{WATCHLIST.excluded}</p>

          {rule ? (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium text-[var(--fg)]">
                {rule.enabled
                  ? `Alerte active sur ${rule.channelType === "slack" ? "Slack" : "Discord"}`
                  : "Alerte désactivée, réactivez-la dans les règles ci-dessous"}
              </p>
              <button type="button" disabled={busy} onClick={() => void onTest(rule.id)} className={BUTTON_CLASS}>
                Envoyer un test
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
              <input
                required
                type="url"
                value={webhookUrl}
                onChange={(event) => setWebhookUrl(event.target.value)}
                aria-label="Adresse du webhook Discord ou Slack"
                placeholder="Webhook Discord ou Slack"
                className="min-w-0 flex-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm text-[var(--fg)] outline-none transition-colors focus:border-[var(--accent-blue)]"
              />
              <button type="submit" disabled={busy} className={BUTTON_CLASS}>
                Activer et tester
              </button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
