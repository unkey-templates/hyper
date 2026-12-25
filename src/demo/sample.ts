import type { LinkStatus } from "../links/constants.ts";
import type { Link } from "../links/links.ts";

/** Where the public demo lives. */
export const DEMO_HOME = "/demo";

/** The made-up company in the demo. `.example` is reserved, so none of these can be a real site. */
export const DEMO_ORIGIN = "https://go.fieldnote.example";
export const DEMO_SITE = "https://fieldnote.example";

export const DAY = 24 * 60 * 60 * 1000;

/** Enough days for the longest period on a link page and the period before it. */
const HISTORY_DAYS = 180;

type Weights = Readonly<Record<string, number>>;

export interface DemoLink extends Link {
  readonly creator: string;
  /** Clicks per UTC day, oldest first. The last one is today. */
  readonly history: readonly number[];
  /** Clicks the visitor made on the short link. They are in `history` too. */
  readonly ownClicks: number;
  readonly referrers: Weights;
  readonly devices: Weights;
  readonly countries: Weights;
}

export interface DemoState {
  readonly now: Date;
  /** Newest first. */
  readonly links: readonly DemoLink[];
}

/** The label for visits without a referrer is up to the page, so this one is never shown. */
export const DIRECT = "";

const AUDIENCES = {
  launch: {
    referrers: {
      "news.ycombinator.com": 34,
      [DIRECT]: 24,
      "x.com": 14,
      "linkedin.com": 11,
      "reddit.com": 8,
      "producthunt.com": 6,
      "google.com": 3,
    },
    devices: { desktop: 63, mobile: 33, tablet: 3, other: 1 },
    countries: {
      "United States": 41,
      Germany: 13,
      "United Kingdom": 12,
      India: 11,
      Canada: 8,
      France: 6,
      Netherlands: 5,
      Brazil: 4,
    },
  },
  email: {
    referrers: {
      [DIRECT]: 48,
      "mail.google.com": 27,
      "outlook.live.com": 12,
      "linkedin.com": 8,
      "google.com": 5,
    },
    devices: { desktop: 52, mobile: 43, tablet: 4, other: 1 },
    countries: {
      "United States": 46,
      "United Kingdom": 15,
      Canada: 11,
      Germany: 9,
      Australia: 8,
      Ireland: 6,
      Spain: 5,
    },
  },
  product: {
    referrers: {
      "google.com": 38,
      [DIRECT]: 29,
      "github.com": 14,
      "stackoverflow.com": 8,
      "chatgpt.com": 7,
      "duckduckgo.com": 4,
    },
    devices: { desktop: 81, mobile: 16, tablet: 2, other: 1 },
    countries: {
      "United States": 34,
      India: 17,
      Germany: 14,
      "United Kingdom": 10,
      France: 8,
      Poland: 7,
      Japan: 6,
      Brazil: 4,
    },
  },
  social: {
    referrers: {
      "instagram.com": 31,
      [DIRECT]: 26,
      "youtube.com": 18,
      "x.com": 13,
      "linkedin.com": 12,
    },
    devices: { desktop: 24, mobile: 70, tablet: 5, other: 1 },
    countries: {
      "United States": 38,
      Brazil: 14,
      "United Kingdom": 13,
      Mexico: 11,
      Canada: 10,
      Spain: 8,
      Japan: 6,
    },
  },
} as const satisfies Record<string, Pick<DemoLink, "referrers" | "devices" | "countries">>;

interface Sample {
  readonly slug: string;
  readonly path: string;
  readonly title: string;
  readonly creator: string;
  readonly audience: keyof typeof AUDIENCES;
  /** Clicks on a typical weekday. */
  readonly daily: number;
  /** How many times busier the first day was. It fades over about a week. */
  readonly spike?: number;
  readonly createdDaysAgo: number;
  /** Days from today to the last day. Negative when it has passed. */
  readonly lastDay?: number;
  readonly archivedDaysAgo?: number;
}

const SAMPLES: readonly Sample[] = [
  {
    slug: "webinar",
    path: "/events/research-that-ships",
    title: "Webinar: Research that ships",
    creator: "Priya Raman",
    audience: "email",
    daily: 58,
    spike: 1.5,
    createdDaysAgo: 9,
    lastDay: 12,
  },
  {
    slug: "v4",
    path: "/blog/fieldnote-4",
    title: "Fieldnote 4 launch post",
    creator: "Maya Lindqvist",
    audience: "launch",
    daily: 145,
    spike: 5,
    createdDaysAgo: 20,
  },
  {
    slug: "trial",
    path: "/start?utm_source=newsletter",
    title: "Newsletter trial button",
    creator: "Priya Raman",
    audience: "email",
    daily: 124,
    createdDaysAgo: 82,
  },
  {
    slug: "guide",
    path: "/docs/getting-started",
    title: "Getting started guide",
    creator: "Tomás Oliveira",
    audience: "product",
    daily: 96,
    createdDaysAgo: 118,
  },
  {
    slug: "ios",
    path: "/download/iphone",
    title: "iPhone app",
    creator: "Maya Lindqvist",
    audience: "social",
    daily: 71,
    createdDaysAgo: 131,
  },
  {
    slug: "podcast",
    path: "/podcast/latest",
    title: "Podcast show notes",
    creator: "Tomás Oliveira",
    audience: "social",
    daily: 34,
    createdDaysAgo: 144,
  },
  {
    slug: "community",
    path: "/community",
    title: "Community chat invite",
    creator: "API (docs-site)",
    audience: "product",
    daily: 41,
    createdDaysAgo: 152,
  },
  {
    slug: "careers",
    path: "/careers",
    title: "Careers page",
    creator: "Maya Lindqvist",
    audience: "social",
    daily: 19,
    createdDaysAgo: 163,
  },
  {
    slug: "early-bird",
    path: "/pricing?plan=early-bird",
    title: "Early bird pricing",
    creator: "Priya Raman",
    audience: "launch",
    daily: 66,
    spike: 2,
    createdDaysAgo: 48,
    lastDay: -17,
  },
  {
    slug: "beta",
    path: "/beta",
    title: "Private beta sign-up",
    creator: "Maya Lindqvist",
    audience: "launch",
    daily: 38,
    createdDaysAgo: 102,
    lastDay: -35,
  },
  {
    slug: "survey",
    path: "/research/customer-survey",
    title: "Customer survey",
    creator: "Tomás Oliveira",
    audience: "email",
    daily: 27,
    createdDaysAgo: 74,
    archivedDaysAgo: 22,
  },
];

/** The same numbers on every run (mulberry32), so the server and the browser draw the same page. */
function sequence(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function historyOf(sample: Sample, today: number, seed: number): number[] {
  const random = sequence(seed);
  const endedDaysAgo = Math.max(-(sample.lastDay ?? 0), sample.archivedDaysAgo ?? 0);
  return Array.from({ length: HISTORY_DAYS }, (_, i) => {
    const daysAgo = HISTORY_DAYS - 1 - i;
    const noise = 0.78 + random() * 0.44;
    const age = sample.createdDaysAgo - daysAgo;
    if (age < 0 || daysAgo < endedDaysAgo) return 0;
    const weekend = [0, 6].includes(new Date(today - daysAgo * DAY).getUTCDay());
    const spike = 1 + ((sample.spike ?? 1) - 1) * Math.exp(-age / 3.5);
    const growth = 1.1 - daysAgo / 260;
    // Today is not over yet.
    const elapsed = daysAgo === 0 ? 0.6 : 1;
    return Math.round(sample.daily * growth * spike * (weekend ? 0.5 : 1) * noise * elapsed);
  });
}

export function startOfDay(date: Date): number {
  return Math.floor(date.getTime() / DAY) * DAY;
}

export function statusOf(link: Pick<Link, "archivedAt" | "expiresAt">, now: Date): LinkStatus {
  if (link.archivedAt) return "archived";
  return link.expiresAt && link.expiresAt <= now ? "expired" : "active";
}

/** A link the visitor just made. Nobody has clicked it yet. */
export function newLink(
  fields: Pick<Link, "slug" | "url" | "title" | "expiresAt">,
  now: Date,
): DemoLink {
  return {
    ...fields,
    id: fields.slug,
    status: "active",
    createdBy: null,
    creator: "you",
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    history: Array.from({ length: HISTORY_DAYS }, () => 0),
    ownClicks: 0,
    referrers: {},
    devices: {},
    countries: {},
  };
}

/** What every visitor starts with. The dates count back from `now`, so the demo never looks old. */
export function sampleState(now: Date): DemoState {
  const today = startOfDay(now);
  const links = SAMPLES.map((sample, i): DemoLink => {
    const { slug, path, title, creator, audience, createdDaysAgo } = sample;
    const createdAt = new Date(today - createdDaysAgo * DAY);
    const dates = {
      expiresAt:
        sample.lastDay === undefined ? null : new Date(today + (sample.lastDay + 1) * DAY - 1),
      archivedAt:
        sample.archivedDaysAgo === undefined
          ? null
          : new Date(today - sample.archivedDaysAgo * DAY),
    };
    return {
      ...newLink({ slug, title, url: DEMO_SITE + path, expiresAt: dates.expiresAt }, createdAt),
      ...dates,
      ...AUDIENCES[audience],
      status: statusOf(dates, now),
      creator,
      history: historyOf(sample, today, i + 1),
    };
  });
  return { now, links };
}
