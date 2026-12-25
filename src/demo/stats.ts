import type { LinkStats } from "../links/schemas.ts";
import type { Overview } from "../links/stats.ts";
import { isoDay } from "../web/format.ts";
import { DAY, type DemoLink, type DemoState, DIRECT, startOfDay } from "./sample.ts";

const sum = (values: readonly number[]): number =>
  values.reduce((total, value) => total + value, 0);

/** Clicks in the last `days` days, and in the same number of days before them. */
function totals({ history }: DemoLink, days: number): { total: number; previous: number } {
  return { total: sum(history.slice(-days)), previous: sum(history.slice(-days * 2, -days)) };
}

/** Splits `total` by weight into whole clicks that add up to it again, largest first. */
export function split(
  total: number,
  weights: Readonly<Record<string, number>>,
): { label: string; clicks: number }[] {
  const whole = sum(Object.values(weights));
  let seen = 0;
  let given = 0;
  return Object.entries(weights)
    .map(([label, weight]) => {
      seen += weight;
      const clicks = Math.round((total * seen) / whole) - given;
      given += clicks;
      return { label, clicks };
    })
    .filter(({ clicks }) => clicks > 0)
    .toSorted((a, b) => b.clicks - a.clicks);
}

/** The visitor's own clicks come on top of the sample ones. They have to be from today. */
function breakdown(link: DemoLink, total: number, weights: DemoLink["referrers"], own: string) {
  const rows = split(total - link.ownClicks, weights);
  if (link.ownClicks === 0) return rows;
  const clicks = (rows.find((row) => row.label === own)?.clicks ?? 0) + link.ownClicks;
  return [...rows.filter((row) => row.label !== own), { label: own, clicks }].toSorted(
    (a, b) => b.clicks - a.clicks,
  );
}

export function demoStats(link: DemoLink, days: number, now: Date): LinkStats {
  const { total, previous } = totals(link, days);
  const today = startOfDay(now);
  return {
    days,
    total,
    previousTotal: previous,
    daily: link.history.slice(-days).map((clicks, i) => ({
      date: isoDay(new Date(today - (days - 1 - i) * DAY)),
      clicks,
    })),
    referrers: breakdown(link, total, link.referrers, DIRECT).map(({ label, clicks }) => ({
      referrer: label === DIRECT ? null : label,
      clicks,
    })),
    devices: breakdown(link, total, link.devices, "desktop").map(({ label, clicks }) => ({
      device: label as LinkStats["devices"][number]["device"],
      clicks,
    })),
  };
}

export function demoCountries(link: DemoLink, days: number) {
  return breakdown(link, totals(link, days).total, link.countries, "Your location");
}

export function demoOverview({ links }: DemoState, days: number): Overview {
  const all = links.map((link) => totals(link, days));
  return {
    activeLinks: links.filter((link) => link.status === "active").length,
    clicksToday: sum(links.map((link) => link.history.at(-1) ?? 0)),
    clicks: sum(all.map(({ total }) => total)),
    previousClicks: sum(all.map(({ previous }) => previous)),
  };
}
