import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { clicks, links } from "../src/db/schema.ts";
import { type Device, referrerHost, visitorDevice } from "../src/links/clicks.ts";
import { createLink, listLinks, updateLink } from "../src/links/links.ts";
import { randomSlug, slugSchema } from "../src/links/slug.ts";
import { dailyClicks, linkStats, overview } from "../src/links/stats.ts";
import { CHROME, db, ORIGIN, resetDatabase, testApp } from "./helpers.ts";

const DAY = 24 * 60 * 60 * 1000;
const API = { type: "api", id: "customer_1" } as const;
const url = "https://example.com/";

beforeEach(resetDatabase);

describe("slugs", () => {
  test("random slugs pass the same rules as chosen ones", () => {
    for (let i = 0; i < 1000; i++) expect(slugSchema.safeParse(randomSlug()).success).toBe(true);
  });

  test.each(["a", "Launch", "two words", "-x", "x-", "a--b", "émile", "../etc", "x".repeat(51)])(
    "%p is not a slug",
    (slug) => {
      expect(slugSchema.safeParse(slug).success).toBe(false);
    },
  );

  test("no slug can hide a page of the app", () => {
    const { app } = testApp();
    const pages = app.routeList
      .map((route) => route.path.split("/")[1] ?? "")
      .filter((segment) => segment !== "" && !segment.startsWith(":"));
    expect(pages.length).toBeGreaterThan(5);
    for (const page of [...pages, "healthz"]) {
      expect([page, slugSchema.safeParse(page).success]).toEqual([page, false]);
    }
  });
});

describe("listing", () => {
  test("walks every link once, newest first, even when links share a timestamp", async () => {
    const createdAt = new Date("2026-01-01T00:00:00Z");
    await db
      .insert(links)
      .values(Array.from({ length: 7 }, (_, i) => ({ slug: `link-${i}`, url, createdAt })));

    const seen: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await listLinks(db, { limit: 3, cursor });
      seen.push(...page.links.map((link) => link.slug));
      cursor = page.nextCursor ?? undefined;
    } while (cursor);

    expect(seen).toHaveLength(7);
    expect(new Set(seen).size).toBe(7);
  });

  test("treats % and _ in a search as plain text", async () => {
    await createLink(db, { url, slug: "plain", title: "Nothing special" }, API);
    await createLink(db, { url, slug: "sale", title: "50% off" }, API);
    const found = async (q: string) =>
      (await listLinks(db, { limit: 10, q })).links.map((link) => link.slug);
    expect(await found("%")).toEqual(["sale"]);
    expect(await found("_")).toEqual([]);
    expect(await found("SPECIAL")).toEqual(["plain"]);
  });

  test("sorts links into one status each", async () => {
    const past = new Date(Date.now() - DAY);
    await db.insert(links).values([
      { slug: "active", url },
      { slug: "later", url, expiresAt: new Date(Date.now() + DAY) },
      { slug: "expired", url, expiresAt: past },
      { slug: "archived", url, expiresAt: past, archivedAt: past },
    ]);
    const slugs = async (status: "active" | "expired" | "archived") => {
      const { links: found } = await listLinks(db, { limit: 10, status });
      expect(found.every((link) => link.status === status)).toBe(true);
      return found.map((link) => link.slug).toSorted();
    };
    expect(await slugs("active")).toEqual(["active", "later"]);
    expect(await slugs("expired")).toEqual(["expired"]);
    expect(await slugs("archived")).toEqual(["archived"]);
  });
});

describe("redirects", () => {
  const visit = (
    app: ReturnType<typeof testApp>,
    path: string,
    init: { method?: string; headers?: Record<string, string> } = {},
  ) => app.request(path, { ...init, headers: { "user-agent": CHROME, ...init.headers } });

  async function recorded(app: ReturnType<typeof testApp>) {
    // Disposing waits for the click inserts, as it does on shutdown.
    await app.app.build().dispose();
    return db.select({ device: clicks.device, referrer: clicks.referrer }).from(clicks);
  }

  test("sends the visitor on and counts the click with the referring host only", async () => {
    await createLink(db, { url: "https://example.com/a?b=c#d", slug: "go" }, API);
    const app = testApp();
    const response = await visit(app, "/go", {
      headers: { referer: "https://www.news.example/story?id=secret" },
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://example.com/a?b=c#d");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await recorded(app)).toEqual([{ device: "desktop", referrer: "news.example" }]);
  });

  test("ignores letter case, because people type links from paper", async () => {
    await createLink(db, { url, slug: "launch" }, API);
    expect((await visit(testApp(), "/LAUNCH")).status).toBe(302);
  });

  test("does not count bots, prefetches, or HEAD requests", async () => {
    await createLink(db, { url, slug: "go" }, API);
    const app = testApp();
    const requests = [
      { headers: { "user-agent": "Slackbot-LinkExpanding 1.0" } },
      { headers: { "user-agent": "curl/8.7.1" } },
      { headers: { "sec-purpose": "prefetch;prerender" } },
      { method: "HEAD" },
    ];
    for (const init of requests) expect((await visit(app, "/go", init)).status).toBe(302);
    expect(await recorded(app)).toEqual([]);
  });

  test("a link that expired or was archived is gone, and restoring brings it back", async () => {
    const link = await createLink(db, { url, slug: "go" }, API);
    const app = testApp();
    await updateLink(db, link.id, { archived: true });
    expect((await visit(app, "/go")).status).toBe(410);
    await updateLink(db, link.id, { archived: false, expiresAt: new Date(Date.now() - 1000) });
    expect((await visit(app, "/go")).status).toBe(410);
    await updateLink(db, link.id, { expiresAt: null });
    expect((await visit(app, "/go")).status).toBe(302);
  });

  test("a link to another domain of this app stops at the second visit", async () => {
    await createLink(db, { url: "http://hop.test/loop", slug: "loop" }, API);
    const app = testApp({ env: { PUBLIC_URL: "https://go.example.com" } });
    expect((await visit(app, "/loop", { headers: { host: "go.example.com" } })).status).toBe(302);
    expect((await visit(app, "/loop")).status).toBe(410);
    expect(await recorded(app)).toHaveLength(1);
  });

  test.each(["/%00ab", "/v1-pricing", "/A%20b"])("%s gets a page, not an error", async (path) => {
    const response = await visit(testApp(), path);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/html");
  });

  test("an unknown slug gets a page, not JSON", async () => {
    const response = await visit(testApp(), "/nothing-here");
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await response.text()).toContain("Page not found");
  });
});

describe("visitors", () => {
  test.each<[string | null, Device | null]>([
    [CHROME, "desktop"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148 Safari/604.1", "mobile"],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0 Mobile Safari/537.36", "mobile"],
    ["Mozilla/5.0 (Linux; Android 15; Tab S9) Chrome/140.0 Safari/537.36", "tablet"],
    ["Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Safari/604.1", "tablet"],
    ["Mozilla/5.0 (PlayStation 5)", "other"],
    ["Mozilla/5.0 (compatible; Googlebot/2.1)", null],
    [null, null],
  ])("%p is %p", (userAgent, device) => {
    expect(visitorDevice(userAgent)).toBe(device);
  });

  test("a referrer from this app or one that is not a URL counts as none", () => {
    const host = new URL(ORIGIN).host;
    expect(referrerHost(`${ORIGIN}/app`, host)).toBeNull();
    expect(referrerHost("not a url", host)).toBeNull();
    expect(referrerHost("https://www.example.com/x", host)).toBe("example.com");
  });
});

describe("stats", () => {
  async function linkWithClicks(ages: number[]) {
    const link = await createLink(db, { url }, API);
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    await db.insert(clicks).values(
      ages.map((daysAgo) => ({
        linkId: link.id,
        device: "mobile" as const,
        createdAt: new Date(today.getTime() - daysAgo * DAY),
      })),
    );
    return link;
  }

  test("counts whole UTC days, with a zero for each quiet day", async () => {
    // Midnight is the edge: 6 days ago is the first instant of the window, 7 is just outside.
    const link = await linkWithClicks([0, 0, 2, 6, 7, 13, 14]);
    const stats = await linkStats(db, link.id, 7);
    expect(stats.daily.map((point) => point.clicks)).toEqual([1, 0, 0, 0, 1, 0, 2]);
    expect(stats.daily.at(-1)?.date).toBe(new Date().toISOString().slice(0, 10));
    expect(stats.total).toBe(4);
    expect(stats.previousTotal).toBe(2);
    expect(stats.devices).toEqual([{ device: "mobile", clicks: 4 }]);
    expect(stats.referrers).toEqual([{ referrer: null, clicks: 4 }]);
  });

  test("the overview and the list agree with the page of each link", async () => {
    const first = await linkWithClicks([0, 1, 8]);
    const second = await linkWithClicks([0]);
    await updateLink(db, second.id, { archived: true });
    expect(await overview(db, 7)).toEqual({
      activeLinks: 1,
      clicksToday: 2,
      clicks: 3,
      previousClicks: 1,
    });
    const trends = await dailyClicks(db, [first.id, second.id], 7);
    expect(trends.get(first.id)).toEqual([0, 0, 0, 0, 0, 1, 1]);
    expect(trends.get(second.id)).toEqual([0, 0, 0, 0, 0, 0, 1]);
  });

  test("deleting a link deletes its clicks", async () => {
    const link = await linkWithClicks([0, 1]);
    await db.delete(links).where(eq(links.id, link.id));
    expect(await db.$count(clicks)).toBe(0);
  });
});
