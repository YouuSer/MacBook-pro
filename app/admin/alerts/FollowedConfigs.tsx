"use client";

import Link from "next/link";
import { formatPrice, formatShortDate } from "@/lib/product-display";
import type { FavoriteConfig } from "@/lib/types";

function getStatus(favorite: FavoriteConfig) {
  if (favorite.currentState === "available") {
    return favorite.bestCurrentPrice === null ? "En stock" : `En stock à ${formatPrice(favorite.bestCurrentPrice)}`;
  }

  return favorite.lastMatchedAt ? `Vu pour la dernière fois le ${formatShortDate(favorite.lastMatchedAt)}` : "Absent";
}

export function FollowedConfigs({
  favorites,
  hasActiveAlert,
  removingId,
  onRemove,
}: {
  favorites: FavoriteConfig[];
  hasActiveAlert: boolean;
  removingId: number | null;
  onRemove: (favoriteId: number) => void;
}) {
  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)]">
      <h2 className="text-lg font-semibold text-[var(--fg)]">Favoris</h2>
      <p className="mt-1 text-sm text-[var(--text-secondary)]">
        {hasActiveAlert
          ? "Leur retour en stock et leurs baisses de prix arrivent au même endroit que vos alertes, quel que soit le coloris."
          : "Activez une alerte ci-dessus pour être prévenu de leur retour : les favoris utilisent la même adresse."}
      </p>

      {favorites.length === 0 ? (
        <p className="mt-5 text-sm text-[var(--text-secondary)]">
          Aucun favori. Ajoutez-en avec l&apos;étoile des cartes du{" "}
          <Link href="/" className="text-[var(--accent-blue)] hover:underline">
            catalogue
          </Link>
          .
        </p>
      ) : (
        <ul className="mt-4 divide-y divide-[var(--border)]">
          {favorites.map((favorite) => (
            <li key={favorite.id} className="flex items-center justify-between gap-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[var(--fg)]">{favorite.label}</p>
                <p className="mt-0.5 text-sm text-[var(--text-secondary)]">{getStatus(favorite)}</p>
              </div>
              <button
                type="button"
                onClick={() => onRemove(favorite.id)}
                disabled={removingId === favorite.id}
                aria-label={`Retirer ${favorite.label}`}
                className="shrink-0 rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--fg)] transition-colors hover:border-[var(--border-hover)] disabled:cursor-wait disabled:opacity-70"
              >
                {removingId === favorite.id ? "Suppression..." : "Retirer"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
