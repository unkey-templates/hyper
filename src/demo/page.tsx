import type { VNode } from "preact";
import { renderSVG } from "uqr";
import { LINK_STATUSES } from "../links/constants.ts";
import { RankedBars } from "../web/charts.tsx";
import type { FormState } from "../web/forms.ts";
import { LinkPage, STAT_WINDOWS } from "../web/pages/link.tsx";
import { LinksPage, OVERVIEW_DAYS } from "../web/pages/links.tsx";
import { DEMO_HOME, DEMO_ORIGIN, type DemoLink, type DemoState } from "./sample.ts";
import { demoCountries, demoOverview, demoStats } from "./stats.ts";

export interface PageExtras {
  readonly notice?: string | undefined;
  readonly form?: FormState | undefined;
}

interface DemoView {
  readonly title: string;
  readonly found: boolean;
  readonly view: VNode;
}

const EMPTY_FORM: FormState = { values: {}, errors: {} };

const linkPattern = new RegExp(`^${DEMO_HOME}/links/([^/]+)$`);

const matches = (link: DemoLink, q: string): boolean =>
  [link.slug, link.title, link.url].some((text) => text?.toLowerCase().includes(q));

function qrCode(text: string): string {
  // Scanners need a white border of four modules.
  const svg = renderSVG(text, { border: 4, ecc: "M" });
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** Draws the page for an address. The server and the browser both call it. */
export function demoView(
  state: DemoState,
  { pathname, searchParams }: URL,
  { notice, form = EMPTY_FORM }: PageExtras = {},
): DemoView {
  const id = linkPattern.exec(pathname)?.[1];
  if (id === undefined) {
    const status = LINK_STATUSES.find((name) => name === searchParams.get("status")) ?? "active";
    const q = searchParams.get("q")?.slice(0, 100) || undefined;
    const term = q?.trim().toLowerCase() ?? "";
    const view = (
      <LinksPage
        home={DEMO_HOME}
        origin={DEMO_ORIGIN}
        form={form}
        totals={demoOverview(state, OVERVIEW_DAYS)}
        links={state.links.filter((link) => link.status === status && matches(link, term))}
        trends={new Map(state.links.map(({ id, history }) => [id, history.slice(-OVERVIEW_DAYS)]))}
        filter={{ status, q }}
        nextCursor={null}
        notice={notice}
      />
    );
    return { title: "Demo", found: true, view };
  }

  const link = state.links.find((candidate) => candidate.id === id);
  if (!link) {
    const view = (
      <div class="card empty">
        <h1>This link is not in the demo</h1>
        <p class="muted">Links you make here are gone after a reload.</p>
        <a class="button" href={DEMO_HOME}>
          See all links
        </a>
      </div>
    );
    return { title: "Link not found", found: false, view };
  }
  const days = STAT_WINDOWS.find((window) => String(window) === searchParams.get("days")) ?? 30;
  const view = (
    <LinkPage
      // Another link is another page, so nothing typed in one shows up in the next.
      key={link.id}
      home={DEMO_HOME}
      origin={DEMO_ORIGIN}
      link={link}
      creator={link.creator}
      stats={demoStats(link, days, state.now)}
      qr={qrCode(`${DEMO_ORIGIN}/${link.slug}`)}
      form={form}
      notice={notice}
    >
      <RankedBars
        title="Countries"
        rows={demoCountries(link, days)}
        note="Only in this demo. Hop does not record countries yet."
      />
    </LinkPage>
  );
  return { title: `${link.title ?? link.slug} | Demo`, found: true, view };
}
