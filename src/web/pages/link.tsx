import type { ComponentChildren } from "preact";
import type { Link } from "../../links/links.ts";
import type { LinkStats } from "../../links/schemas.ts";
import { DailyChart, RankedBars } from "../charts.tsx";
import { ConfirmButton, CopyButton, Field, Notice } from "../components.tsx";
import { formatChange, formatDate, formatNumber, isoDay } from "../format.ts";
import type { FormState } from "../forms.ts";
import { ShortUrl, StatusBadge } from "./links.tsx";

export const STAT_WINDOWS = [7, 30, 90] as const;

const DEVICE_LABELS: Record<LinkStats["devices"][number]["device"], string> = {
  desktop: "Desktop",
  mobile: "Phone",
  tablet: "Tablet",
  other: "Other",
};

export interface LinkPageProps {
  /** The path of the list: `/app`, or `/demo` for the public demo. */
  home: string;
  origin: string;
  link: Link;
  creator: string;
  stats: LinkStats;
  /** The address of the QR code image. */
  qr: string;
  form: FormState;
  notice?: string | undefined;
  /** One more card beside referrers and devices. */
  children?: ComponentChildren;
}

export function LinkPage(props: LinkPageProps) {
  const { home, origin, link, creator, stats, qr, form, notice, children } = props;
  const path = `${home}/links/${link.id}`;
  const shortUrl = `${origin}/${link.slug}`;
  return (
    <>
      <div class="stack-tight">
        <p>
          <a href={home}>All links</a>
        </p>
        <div class="split">
          <h1 class="row">
            <a class="short" href={shortUrl}>
              <ShortUrl origin={origin} slug={link.slug} />
            </a>
            <StatusBadge status={link.status} />
          </h1>
          <div class="row">
            <CopyButton text={shortUrl} label="Copy link" />
            <form class="inline" method="post" action={`${path}/archive`}>
              <input type="hidden" name="archived" value={link.archivedAt ? "false" : "true"} />
              <button class="quiet">{link.archivedAt ? "Restore" : "Archive"}</button>
            </form>
            <ConfirmButton
              id="delete-link"
              action="Delete"
              target={shortUrl}
              title="Delete this link?"
              post={`${path}/delete`}
            >
              The link stops working and its clicks are deleted. This cannot be undone.
            </ConfirmButton>
          </div>
        </div>
        {link.title && <p class="muted">{link.title}</p>}
      </div>
      {notice && <Notice>{notice}</Notice>}

      <nav class="tabs" aria-label="Period">
        {STAT_WINDOWS.map((days) => (
          <a
            key={days}
            href={`${path}?days=${days}`}
            aria-current={days === stats.days ? "page" : undefined}
          >
            {days} days
          </a>
        ))}
      </nav>
      <section class="card stack-tight" aria-label="Clicks">
        <dl class="tile">
          <dt>Clicks, last {stats.days} days</dt>
          <dd class="value">{formatNumber(stats.total)}</dd>
          <dd class="muted small">{formatChange(stats.total, stats.previousTotal, stats.days)}</dd>
        </dl>
        <DailyChart daily={stats.daily} />
      </section>
      <div class={children ? "three" : "two"}>
        <RankedBars
          title="Referrers"
          rows={stats.referrers.map(({ referrer, clicks }) => ({
            label: referrer ?? "Direct or unknown",
            clicks,
          }))}
        />
        <RankedBars
          title="Devices"
          rows={stats.devices.map(({ device, clicks }) => ({
            label: DEVICE_LABELS[device],
            clicks,
          }))}
        />
        {children}
      </div>

      <div class="two">
        <section class="card stack-tight" aria-labelledby="edit-title">
          <h2 id="edit-title">Edit</h2>
          <form method="post" action={path}>
            <Field
              name="url"
              label="Destination"
              inputmode="url"
              autocomplete="off"
              required
              maxlength={2048}
              value={link.url}
              form={form}
            />
            <Field
              name="title"
              label="Title (optional)"
              autocomplete="off"
              maxlength={120}
              value={link.title ?? ""}
              form={form}
            />
            <Field
              name="expiresOn"
              label="Last day (optional)"
              type="date"
              value={link.expiresAt ? isoDay(link.expiresAt) : ""}
              hint="The link works until this day ends in UTC. Leave empty to keep it working."
              form={form}
            />
            <button class="primary">Save</button>
          </form>
        </section>
        <section class="card stack-tight" aria-labelledby="share-title">
          <h2 id="share-title">Share</h2>
          <img class="qr" src={qr} alt={`QR code for ${shortUrl}`} />
          <p>
            <a href={qr} download={`${link.slug}.svg`}>
              Download QR code
            </a>
          </p>
          <dl class="facts small">
            <dt>Goes to</dt>
            <dd>
              <a href={link.url} rel="noreferrer">
                {link.url}
              </a>
            </dd>
            <dt>Created</dt>
            <dd>
              {formatDate(link.createdAt)} by {creator}
            </dd>
            {link.expiresAt && (
              <>
                <dt>{link.status === "expired" ? "Expired" : "Expires"}</dt>
                <dd>{formatDate(link.expiresAt)}</dd>
              </>
            )}
          </dl>
        </section>
      </div>
    </>
  );
}
