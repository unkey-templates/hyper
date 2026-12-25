import { createUser } from "../auth/users.ts";
import type { Device } from "../links/clicks.ts";
import { openDatabase } from "./client.ts";
import { clicks, links, users } from "./schema.ts";

const DAY = 24 * 60 * 60 * 1000;

const OWNER = { email: "ada@example.com", name: "Ada Lovelace", password: "correct horse battery" };

const LINKS = [
  {
    slug: "launch",
    url: "https://example.com/blog/spring-launch",
    title: "Spring launch",
    daily: 42,
  },
  {
    slug: "guide",
    url: "https://example.com/docs/getting-started",
    title: "Getting started guide",
    daily: 18,
  },
  { slug: "careers", url: "https://example.com/careers", title: "Careers page", daily: 9 },
  {
    slug: "book-a-demo",
    url: "https://example.com/demo?utm_source=newsletter",
    title: "Book a demo",
    daily: 14,
  },
  {
    slug: "meetup",
    url: "https://example.com/events/october-meetup",
    title: "October meetup",
    daily: 5,
  },
  { slug: "changelog", url: "https://example.com/changelog", title: null, daily: 3 },
] as const;

const REFERRERS = [null, null, "news.ycombinator.com", "google.com", "linkedin.com", "github.com"];
const DEVICES: Device[] = ["desktop", "desktop", "desktop", "mobile", "mobile", "tablet"];

/** The same numbers on every run (mulberry32), so screenshots do not change. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

const url = Bun.env.DATABASE_URL;
if (!url) throw new Error("Set DATABASE_URL.");
if (!["localhost", "127.0.0.1"].includes(new URL(url).hostname)) {
  throw new Error("The seed account has a public password. It only goes in a local database.");
}
const { db, close } = openDatabase(url, { max: 1 });

try {
  if ((await db.$count(users)) > 0) {
    console.log("The database already has accounts. Nothing to seed.");
  } else {
    await seed();
    console.log(`Seeded. Sign in as ${OWNER.email} with the password "${OWNER.password}".`);
  }
} finally {
  await close();
}

async function seed(): Promise<void> {
  const random = sequence(7);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)] as T;
  const owner = await createUser(db, { ...OWNER, role: "owner" });
  const now = Date.now();

  for (const [i, { slug, url: destination, title, daily }] of LINKS.entries()) {
    const [link] = await db
      .insert(links)
      .values({
        slug,
        url: destination,
        title,
        createdByUserId: owner.id,
        createdAt: new Date(now - (60 + i) * DAY),
      })
      .returning({ id: links.id });
    if (!link) throw new Error("The insert returned no link.");

    const visits = Array.from({ length: 60 }, (_, daysAgo) => {
      const weekend = [0, 6].includes(new Date(now - daysAgo * DAY).getUTCDay());
      const growth = 1.3 - daysAgo / 90;
      const count = Math.round(daily * growth * (weekend ? 0.4 : 1) * (0.6 + random() * 0.8));
      return Array.from({ length: count }, () => ({
        linkId: link.id,
        referrer: pick(REFERRERS),
        device: pick(DEVICES),
        createdAt: new Date(now - (daysAgo + random()) * DAY),
      }));
    }).flat();
    await db.insert(clicks).values(visits);
  }
}
