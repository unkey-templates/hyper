const numbers = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const dates = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const shortDates = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

export const formatNumber = (value: number): string => numbers.format(value);

/** Full below 10,000 and short above, such as 12.9K. */
export const formatCompact = (value: number): string =>
  value < 10_000 ? numbers.format(value) : compact.format(value);

export const formatDate = (date: Date): string => dates.format(date);

/** The UTC day, as date fields write it: `2026-01-31`. */
export const isoDay = (date: Date): string => date.toISOString().slice(0, 10);

/** Takes a day such as `2026-01-31`. */
export const formatDay = (day: string): string => shortDates.format(new Date(`${day}T00:00:00Z`));

export const clicksLabel = (count: number): string =>
  `${formatNumber(count)} ${count === 1 ? "click" : "clicks"}`;

/** The change against an earlier period, such as `12% more than the 30 days before`. */
export function formatChange(current: number, previous: number, days: number): string {
  const before = `the ${days} days before`;
  if (previous === 0) return `No clicks in ${before}`;
  const percent = Math.round((Math.abs(current - previous) / previous) * 100);
  if (percent === 0) return `Same as ${before}`;
  return `${formatNumber(percent)}% ${current > previous ? "more" : "fewer"} than ${before}`;
}
