import { formatShortDate } from "@/lib/product-display";
import { DAY } from "@/lib/restock";
import type { AppearancePeriod } from "@/lib/tracking";

export const TIMELINE_DAYS = 180;

function getMonths(start: number, end: number) {
  const months: Array<{ at: number; label: string }> = [];
  const cursor = new Date(start);
  cursor.setUTCDate(1);
  cursor.setUTCHours(0, 0, 0, 0);
  cursor.setUTCMonth(cursor.getUTCMonth() + 1);

  while (cursor.getTime() < end) {
    months.push({
      at: cursor.getTime(),
      label: cursor.toLocaleDateString("fr-FR", { month: "short", timeZone: "UTC" }),
    });
    cursor.setUTCMonth(cursor.getUTCMonth() + 1);
  }

  return months;
}

// Une bande par période en stock. L'échelle est la même partout, pour comparer les Mac d'un coup d'œil.
export function StockTimeline({
  periods,
  now,
  size = "small",
}: {
  periods: AppearancePeriod[];
  now: number;
  size?: "small" | "large";
}) {
  const start = now - TIMELINE_DAYS * DAY;
  const position = (time: number) => ((time - start) / (now - start)) * 100;
  const months = getMonths(start, now);
  const visible = periods.filter((period) => Date.parse(period.lastSeenAt) >= start);
  const isLarge = size === "large";

  return (
    <div>
      <div
        role="img"
        aria-label={`En stock ${visible.length} fois ces six derniers mois`}
        className={`relative overflow-hidden rounded-lg bg-[var(--badge-muted-bg)] ${isLarge ? "h-16" : "h-8"}`}
      >
        {months.map(({ at }) => (
          <span key={at} className="absolute inset-y-0 w-px bg-[var(--surface)]" style={{ left: `${position(at)}%` }} />
        ))}
        {visible.map((period) => {
          const from = Math.max(position(Date.parse(period.firstSeenAt)), 0);
          const to = position(Date.parse(period.lastSeenAt));

          return (
            <span
              key={period.firstSeenAt}
              title={`Du ${formatShortDate(period.firstSeenAt)} au ${formatShortDate(period.lastSeenAt)}`}
              className="absolute inset-y-0 min-w-[3px] rounded-[2px] bg-[var(--accent-blue)]"
              style={{ left: `min(${from}%, 100% - 3px)`, width: `${to - from}%` }}
            />
          );
        })}
      </div>
      <div aria-hidden className="relative mt-1.5 h-4 text-[11px] text-[var(--text-secondary)]">
        {months.map(({ at, label }) =>
          position(at) < 92 ? (
            <span key={at} className={`absolute ${position(at) < 80 ? "" : "hidden sm:inline"}`} style={{ left: `${position(at)}%` }}>
              {label}
            </span>
          ) : null
        )}
        <span className="absolute right-0 bg-[var(--surface)] pl-2">auj.</span>
      </div>
    </div>
  );
}
