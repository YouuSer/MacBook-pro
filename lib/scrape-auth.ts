import { createHash, timingSafeEqual } from "node:crypto";

function digest(value: string) {
  return createHash("sha256").update(value).digest();
}

// Un scan écrit en base et envoie des webhooks : sans secret configuré, l'accès est refusé.
export function hasValidCronSecret(
  authorization: string | null,
  secret: string | undefined
) {
  const expected = secret?.trim();

  if (!expected || !authorization) {
    return false;
  }

  return timingSafeEqual(digest(authorization), digest(`Bearer ${expected}`));
}
