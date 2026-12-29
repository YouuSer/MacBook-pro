import { getColorHex, getColorLabel } from "@/lib/product-display";
import type { Product } from "@/lib/types";

export function ColorDot({ color }: { color: string }) {
  return (
    <span
      aria-hidden
      className="inline-block h-3.5 w-3.5 shrink-0 rounded-full shadow-[inset_0_0_0_1px_rgb(128_128_128_/_0.45)]"
      style={{ backgroundColor: getColorHex(color) ?? "var(--surface-secondary)" }}
    />
  );
}

export function ColorSwatches({ offers }: { offers: Product[] }) {
  const colors = Array.from(new Set(offers.map((offer) => offer.color).filter(Boolean)));

  if (colors.length === 0) {
    return null;
  }

  return (
    <p className="flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
      <span className="flex gap-1">
        {colors.map((color) => (
          <ColorDot key={color} color={color} />
        ))}
      </span>
      {colors.length > 2 ? `${colors.length} coloris` : colors.map(getColorLabel).join(", ")}
    </p>
  );
}
