import { and, count, desc, eq, gte, inArray, lt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { clicks, links } from "../db/schema.ts";
import { hasStatus } from "./links.ts";
import type { LinkStats } from "./schemas.ts";

const DAY = 24 * 60 * 60 * 1000;

/** Midnight UTC, `daysAgo` days before today. Every window counts whole UTC days, today included. */
function utcDay(daysAgo: number): Date {
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  return new Date(today.getTime() - daysAgo * DAY);
}

const day = sql<string>`to_char(${clicks.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;

function windowDates(days: number): string[] {
  return Array.from({ length: days }, (_, i) =>
    utcDay(days - 1 - i)
      .toISOString()
      .slice(0, 10),
  );
}

export async function linkStats(db: Db, linkId: string, days: number): Promise<LinkStats> {
  const start = utcDay(days - 1);
  const inWindow = and(eq(clicks.linkId, linkId), gte(clicks.createdAt, start));
  const beforeWindow = and(
    eq(clicks.linkId, linkId),
    gte(clicks.createdAt, utcDay(days * 2 - 1)),
    lt(clicks.createdAt, start),
  );
  const [byDay, referrers, devices, previousTotal] = await Promise.all([
    db.select({ day, clicks: count() }).from(clicks).where(inWindow).groupBy(day),
    db
      .select({ referrer: clicks.referrer, clicks: count() })
      .from(clicks)
      .where(inWindow)
      .groupBy(clicks.referrer)
      .orderBy(desc(count()), clicks.referrer)
      .limit(10),
    db
      .select({ device: clicks.device, clicks: count() })
      .from(clicks)
      .where(inWindow)
      .groupBy(clicks.device)
      .orderBy(desc(count()), clicks.device),
    db.$count(clicks, beforeWindow),
  ]);
  const counts = new Map(byDay.map((row) => [row.day, row.clicks]));
  const daily = windowDates(days).map((date) => ({ date, clicks: counts.get(date) ?? 0 }));
  return {
    days,
    total: daily.reduce((sum, point) => sum + point.clicks, 0),
    previousTotal,
    daily,
    referrers,
    devices,
  };
}

/** Clicks per day for each link, oldest day first. */
export async function dailyClicks(
  db: Db,
  linkIds: readonly string[],
  days: number,
): Promise<Map<string, number[]>> {
  const dates = windowDates(days);
  const series = new Map(linkIds.map((id) => [id, dates.map(() => 0)]));
  if (linkIds.length === 0) return series;
  const rows = await db
    .select({ linkId: clicks.linkId, day, clicks: count() })
    .from(clicks)
    .where(and(inArray(clicks.linkId, [...linkIds]), gte(clicks.createdAt, utcDay(days - 1))))
    .groupBy(clicks.linkId, day);
  for (const row of rows) {
    const points = series.get(row.linkId);
    const index = dates.indexOf(row.day);
    if (points && index >= 0) points[index] = row.clicks;
  }
  return series;
}

export interface Overview {
  readonly activeLinks: number;
  readonly clicksToday: number;
  readonly clicks: number;
  readonly previousClicks: number;
}

/** Totals for the whole team over the last `days` days. */
export async function overview(db: Db, days: number): Promise<Overview> {
  const start = utcDay(days - 1);
  const since = (from: Date) =>
    sql<number>`count(*) filter (where ${gte(clicks.createdAt, from)})::int`;
  const [activeLinks, [totals]] = await Promise.all([
    db.$count(links, hasStatus("active")),
    db
      .select({
        clicksToday: since(utcDay(0)),
        clicks: since(start),
        both: sql<number>`count(*)::int`,
      })
      .from(clicks)
      .where(gte(clicks.createdAt, utcDay(days * 2 - 1))),
  ]);
  const { clicksToday = 0, clicks: current = 0, both = 0 } = totals ?? {};
  return { activeLinks, clicksToday, clicks: current, previousClicks: both - current };
}
