"use client";

import { useEffect, useMemo, useState } from "react";
import type { Product } from "@/lib/types";

export type ExpiredStatus = "loading" | "ready" | "error";

// Rechargées quand les offres en stock changent (favori ajouté, nouveau scan), sans vider les précédentes.
export function useExpiredProducts(available: Product[]) {
  const [loaded, setLoaded] = useState<Product[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();

    fetch("/api/products", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }
        setLoaded((await response.json()) as Product[]);
        setFailed(false);
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          console.error("Failed to load expired products", error);
          setFailed(true);
        }
      });

    return () => controller.abort();
  }, [available]);

  // Un scan peut passer entre la page et cette requête : une offre affichée en stock le reste.
  const expired = useMemo(() => {
    const inStock = new Set(available.map((product) => product.partNumber));
    return (loaded ?? []).filter((product) => !inStock.has(product.partNumber));
  }, [available, loaded]);

  const status: ExpiredStatus = loaded ? "ready" : failed ? "error" : "loading";
  return { expired, status };
}
