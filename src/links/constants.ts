// Values the browser needs too, so this file imports nothing.

/** First path segments the app itself serves. A test checks this list against the real routes. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "app",
  "assets",
  "demo",
  "docs",
  "healthz",
  "invite",
  "login",
  "logout",
  "v1",
]);

export const LINK_STATUSES = ["active", "expired", "archived"] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];
