import { RESERVED_SLUGS } from "../links/constants.ts";
import type { Link } from "../links/links.ts";
import { isoDay } from "../web/format.ts";
import type { FormState } from "../web/forms.ts";
import {
  DEMO_HOME,
  DEMO_ORIGIN,
  type DemoLink,
  type DemoState,
  newLink,
  statusOf,
} from "./sample.ts";

type Fields = Readonly<Record<string, string>>;

/** What a form post did: a new state and page, or a form with errors to show again. */
export type Outcome =
  | { readonly state: DemoState; readonly path: string; readonly notice: string }
  | { readonly form: FormState };

function urlError(url: string): string | undefined {
  const parsed = URL.parse(url);
  if (!parsed || !/^https?:$/.test(parsed.protocol)) return "Enter a full http or https URL.";
  if (url.length > 2048) return "Use at most 2048 characters.";
  if (parsed.username || parsed.password) return "Remove the username and password from the URL.";
  if (parsed.origin === DEMO_ORIGIN) return "A link cannot point back at this site.";
  return undefined;
}

function slugError(slug: string, links: readonly Link[]): string | undefined {
  if (slug.length < 2) return "Use at least 2 characters.";
  if (slug.length > 50) return "Use at most 50 characters.";
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug))
    return "Use lowercase letters, numbers, and single hyphens.";
  if (RESERVED_SLUGS.has(slug)) return "This slug is reserved.";
  if (links.some((link) => link.slug === slug)) return "Another link uses this slug.";
  return undefined;
}

/**
 * The rules of the real forms in `src/web/forms.ts`, without Zod, so the page stays small. A test
 * checks that both give the same messages.
 */
export function readLinkForm(values: Fields, links: readonly Link[], current?: Link) {
  const errors: Record<string, string> = {};
  const typed = values.url?.trim() ?? "";
  const full = typed.includes("://") ? typed : `https://${typed}`;
  const badUrl = typed ? urlError(full) : "Enter a URL.";
  if (badUrl) errors.url = badUrl;

  const slug = values.slug?.trim().toLowerCase() || undefined;
  const badSlug = slug && slugError(slug, links);
  if (badSlug) errors.slug = badSlug;

  const title = values.title?.trim() || null;
  if (title && title.length > 120) errors.title = "Use at most 120 characters.";

  const day = values.expiresOn?.trim();
  const unchanged = current?.expiresAt && day === isoDay(current.expiresAt);
  const expiresAt = unchanged ? current.expiresAt : day ? new Date(`${day}T23:59:59.999Z`) : null;
  if (expiresAt && Number.isNaN(expiresAt.getTime())) errors.expiresOn = "Enter a date.";
  else if (expiresAt && !unchanged && expiresAt.getTime() <= Date.now())
    errors.expiresOn = "Pick today or a later day.";

  if (Object.keys(errors).length > 0) return { ok: false, form: { values, errors } } as const;
  return { ok: true, data: { url: new URL(full).href, slug, title, expiresAt } } as const;
}

const ALPHABET = "23456789bcdfghjkmnpqrstvwxyz";

function unusedSlug(links: readonly Link[]): string {
  const slug = Array.from(
    { length: 7 },
    () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)],
  ).join("");
  return links.some((link) => link.slug === slug) ? unusedSlug(links) : slug;
}

const linkPath = (link: Link): string => `${DEMO_HOME}/links/${link.id}`;

function change(state: DemoState, id: string, patch: Partial<DemoLink>): DemoState {
  const links = state.links.map((link) => {
    if (link.id !== id) return link;
    const changed = { ...link, ...patch };
    return { ...changed, status: statusOf(changed, new Date()) };
  });
  return { ...state, links };
}

/** Does what the dashboard does with a form post, to the state in this tab. */
export function submit(state: DemoState, action: string, values: Fields): Outcome | undefined {
  if (action === `${DEMO_HOME}/links`) {
    const parsed = readLinkForm(values, state.links);
    if (!parsed.ok) return { form: parsed.form };
    const slug = parsed.data.slug ?? unusedSlug(state.links);
    const link = newLink({ ...parsed.data, slug }, new Date());
    return {
      state: { ...state, links: [link, ...state.links] },
      path: linkPath(link),
      notice: "Link created. Click the short link to count your first visit.",
    };
  }

  const [id, verb] = action.replace(`${DEMO_HOME}/links/`, "").split("/");
  const link = state.links.find((candidate) => candidate.id === id);
  if (!link) return undefined;

  if (verb === "archive") {
    const archivedAt = values.archived === "true" ? new Date() : null;
    return {
      state: change(state, link.id, { archivedAt }),
      path: linkPath(link),
      notice: archivedAt ? "Link archived. It no longer redirects." : "Link restored.",
    };
  }
  if (verb === "delete") {
    const links = state.links.filter((candidate) => candidate !== link);
    return { state: { ...state, links }, path: DEMO_HOME, notice: "Link deleted." };
  }
  const parsed = readLinkForm(values, state.links, link);
  if (!parsed.ok) return { form: parsed.form };
  const { url, title, expiresAt } = parsed.data;
  return {
    state: change(state, link.id, { url, title, expiresAt }),
    path: linkPath(link),
    notice: "Changes saved.",
  };
}

/** Counts a visit to a short link, unless it has ended. */
export function visit(state: DemoState, slug: string): { state: DemoState; notice: string } {
  const link = state.links.find((candidate) => candidate.slug === slug);
  if (link?.status !== "active") {
    return { state, notice: "This link has ended, so visitors see a page that says so." };
  }
  const history = link.history.with(-1, (link.history.at(-1) ?? 0) + 1);
  return {
    state: change(state, link.id, { history, ownClicks: link.ownClicks + 1 }),
    notice: `Click counted. Outside this demo, you would now be at ${link.url}`,
  };
}
