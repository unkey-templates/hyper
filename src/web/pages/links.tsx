import type { Link } from "../../links/links.ts";
import { LINK_STATUSES, type LinkStatus } from "../../links/constants.ts";
import type { Overview } from "../../links/stats.ts";
import { Sparkline } from "../charts.tsx";
import { CopyButton, Field, Notice } from "../components.tsx";
import { clicksLabel, formatChange, formatCompact } from "../format.ts";
import type { FormState } from "../forms.ts";

/** The window for the totals and trends on this page. */
export const OVERVIEW_DAYS = 30;

const LABELS: Record<LinkStatus, string> = {
  active: "Active",
  expired: "Expired",
  archived: "Archived",
};

export function StatusBadge({ status }: { status: LinkStatus }) {
  return status === "active" ? null : <span class="badge">{LABELS[status]}</span>;
}

export function ShortUrl({ origin, slug }: { origin: string; slug: string }) {
  return (
    <>
      <span class="host">{origin.replace(/^https?:\/\//, "")}/</span>
      {slug}
    </>
  );
}

function listHref(
  home: string,
  filter: { status: LinkStatus; q?: string | undefined; cursor?: string | null },
) {
  const params = new URLSearchParams({ status: filter.status });
  if (filter.q) params.set("q", filter.q);
  if (filter.cursor) params.set("cursor", filter.cursor);
  return `${home}?${params}`;
}

function CreateLink({ home, form, origin }: { home: string; form: FormState; origin: string }) {
  return (
    <section class="card stack-tight" aria-labelledby="create-title">
      <h2 id="create-title">New link</h2>
      {form.errors.form && <Notice bad>{form.errors.form}</Notice>}
      <form class="create" method="post" action={`${home}/links`}>
        <Field
          name="url"
          label="Destination"
          class="wide"
          inputmode="url"
          autocomplete="off"
          placeholder="https://example.com/launch"
          required
          maxlength={2048}
          form={form}
        />
        <Field
          name="slug"
          label="Slug (optional)"
          autocomplete="off"
          autocapitalize="none"
          spellcheck={false}
          placeholder="launch"
          maxlength={50}
          hint={`${new URL(origin).host}/…`}
          form={form}
        />
        <Field
          name="title"
          label="Title (optional)"
          autocomplete="off"
          placeholder="Spring launch"
          maxlength={120}
          form={form}
        />
        <Field
          name="expiresOn"
          label="Last day (optional)"
          type="date"
          hint="Works all day, UTC"
          form={form}
        />
        <button class="primary">Create link</button>
      </form>
    </section>
  );
}

function Totals({ totals }: { totals: Overview }) {
  return (
    <dl class="tiles">
      <div class="card tile">
        <dt>Clicks, last {OVERVIEW_DAYS} days</dt>
        <dd class="value">{formatCompact(totals.clicks)}</dd>
        <dd class="muted small">
          {formatChange(totals.clicks, totals.previousClicks, OVERVIEW_DAYS)}
        </dd>
      </div>
      <div class="card tile">
        <dt>Clicks today</dt>
        <dd class="value">{formatCompact(totals.clicksToday)}</dd>
        <dd class="muted small">Since midnight UTC</dd>
      </div>
      <div class="card tile">
        <dt>Active links</dt>
        <dd class="value">{formatCompact(totals.activeLinks)}</dd>
        <dd class="muted small">Redirecting now</dd>
      </div>
    </dl>
  );
}

interface LinkRowProps {
  home: string;
  link: Link;
  points: readonly number[];
  origin: string;
}

function LinkRow({ home, link, points, origin }: LinkRowProps) {
  const total = points.reduce((sum, clicks) => sum + clicks, 0);
  return (
    <li>
      <div class="link-text">
        <div>
          <a class="short" href={`${home}/links/${link.id}`}>
            <ShortUrl origin={origin} slug={link.slug} />
          </a>{" "}
          <StatusBadge status={link.status} />
        </div>
        <div class="muted small" title={link.url}>
          {link.title ? `${link.title} · ${link.url}` : link.url}
        </div>
      </div>
      <Sparkline points={points} />
      <div class="count">
        {clicksLabel(total)} <span class="muted small">in {OVERVIEW_DAYS} days</span>
      </div>
      <CopyButton text={`${origin}/${link.slug}`} />
    </li>
  );
}

export interface LinksPageProps {
  /** The path of the list: `/app`, or `/demo` for the public demo. */
  home: string;
  origin: string;
  form: FormState;
  totals: Overview;
  links: readonly Link[];
  trends: ReadonlyMap<string, readonly number[]>;
  filter: { status: LinkStatus; q?: string | undefined; cursor?: string | undefined };
  nextCursor: string | null;
  notice?: string | undefined;
}

export function LinksPage(props: LinksPageProps) {
  const { home, origin, form, totals, links, trends, filter, nextCursor, notice } = props;
  return (
    <>
      <h1>Links</h1>
      {notice && <Notice>{notice}</Notice>}
      <Totals totals={totals} />
      <CreateLink home={home} form={form} origin={origin} />
      <section class="stack-tight" aria-label="All links">
        <div class="filters">
          <nav class="tabs" aria-label="Status">
            {LINK_STATUSES.map((status) => (
              <a
                key={status}
                href={listHref(home, { status, q: filter.q })}
                aria-current={status === filter.status ? "page" : undefined}
              >
                {LABELS[status]}
              </a>
            ))}
          </nav>
          <form class="search" method="get" action={home} role="search">
            <input type="hidden" name="status" value={filter.status} />
            <input
              type="search"
              name="q"
              aria-label="Search links"
              placeholder="Search links"
              value={filter.q}
              maxlength={100}
            />
            <button class="quiet">Search</button>
          </form>
        </div>
        {links.length > 0 ? (
          <ul class="card list">
            {links.map((link) => (
              <LinkRow
                key={link.id}
                home={home}
                link={link}
                points={trends.get(link.id) ?? []}
                origin={origin}
              />
            ))}
          </ul>
        ) : (
          <EmptyList home={home} filter={filter} />
        )}
        {(filter.cursor || nextCursor) && (
          <nav class="row" aria-label="Pages">
            {filter.cursor && (
              <a class="button quiet" href={listHref(home, { ...filter, cursor: null })}>
                Newest
              </a>
            )}
            {nextCursor && (
              <a class="button quiet" href={listHref(home, { ...filter, cursor: nextCursor })}>
                Older links
              </a>
            )}
          </nav>
        )}
      </section>
    </>
  );
}

const EMPTY_HINTS: Record<LinkStatus, string> = {
  active: "Paste a destination above to make the first one.",
  expired: "A link moves here after its last day.",
  archived: "Links you archive move here.",
};

function EmptyList({ home, filter }: Pick<LinksPageProps, "home" | "filter">) {
  const label = LABELS[filter.status].toLowerCase();
  return (
    <div class="card empty">
      <h2>{filter.q ? `No ${label} links match "${filter.q}"` : `No ${label} links`}</h2>
      <p class="muted">
        {filter.q ? (
          <a href={listHref(home, { status: filter.status })}>Clear the search</a>
        ) : (
          EMPTY_HINTS[filter.status]
        )}
      </p>
    </div>
  );
}
