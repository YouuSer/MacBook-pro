"use client";

import { useCallback, useState } from "react";
import { buildBookmarklet } from "@/lib/retailer-capture";

export function BookmarkletInstall() {
  const [message, setMessage] = useState<string | null>(null);
  // React refuse les adresses « javascript: » : on la pose directement sur le lien à glisser.
  const attachHref = useCallback((node: HTMLAnchorElement | null) => {
    node?.setAttribute("href", buildBookmarklet(window.location.origin));
  }, []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(buildBookmarklet(window.location.origin));
      setMessage("Adresse copiée : créez un favori et collez-la à la place de son adresse.");
    } catch {
      setMessage("Copie impossible : glissez plutôt le bouton dans la barre de favoris.");
    }
  }

  return (
    <div className="mt-5 rounded-2xl bg-[var(--surface-secondary)] px-4 py-4">
      <p className="text-sm text-[var(--text-secondary)]">
        Glissez ce bouton dans votre barre de favoris, puis cliquez dessus depuis la fiche d&apos;un Mac
        neuf. Fnac, Darty et Boulanger : tout est prérempli. Amazon : le prix reste à saisir.
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-4">
        <a
          ref={attachHref}
          draggable
          onClick={(event) => {
            event.preventDefault();
            setMessage("Glissez ce bouton dans la barre de favoris plutôt que de cliquer dessus ici.");
          }}
          className="cursor-grab rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 py-2 text-sm font-medium text-[var(--fg)] shadow-[var(--shadow-sm)] active:cursor-grabbing"
        >
          Ajouter à Refurb Monitor
        </a>
        <button type="button" onClick={() => void copy()} className="text-sm text-[var(--accent-blue)] hover:underline">
          Copier l&apos;adresse
        </button>
      </div>
      <p role="status" className="mt-2 text-xs text-[var(--text-secondary)] empty:hidden">
        {message}
      </p>
    </div>
  );
}
