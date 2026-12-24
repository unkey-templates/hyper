import type { Db } from "../db/client.ts";
import { clicks, type device } from "../db/schema.ts";

export type Device = (typeof device.enumValues)[number];

const AUTOMATED =
  /bot|crawl|spider|slurp|preview|scan|monitor|facebookexternalhit|whatsapp|headless|curl|wget|python|java\/|go-http|okhttp|axios|node|undici|bun\//i;

/** The device class, or null when the visitor is a script, crawler, or link preview. */
export function visitorDevice(userAgent: string | null): Device | null {
  if (!userAgent || AUTOMATED.test(userAgent)) return null;
  if (/ipad|tablet|android(?!.*mobile)/i.test(userAgent)) return "tablet";
  if (/mobi|iphone|android/i.test(userAgent)) return "mobile";
  if (/windows|macintosh|linux|cros/i.test(userAgent)) return "desktop";
  return "other";
}

/** The referring host without `www.`, or null when there is none or it is this app. */
export function referrerHost(referer: string | null, ownHost: string | null): string | null {
  if (!referer || !URL.canParse(referer)) return null;
  const { host, hostname } = new URL(referer);
  if (host === ownHost || hostname === "") return null;
  return hostname.replace(/^www\./, "");
}

export interface ClickRecorder {
  /** Counts a visit without making the visitor wait for the insert. */
  record(linkId: string, req: Request): void;
  /** Waits for every insert that has started. Call it before the pool closes. */
  flush(): Promise<void>;
}

export function clickRecorder(db: Db): ClickRecorder {
  const pending = new Set<Promise<void>>();
  return {
    record(linkId, req) {
      const { headers } = req;
      const device = visitorDevice(headers.get("user-agent"));
      const speculative = headers.get("sec-purpose")?.includes("prefetch") ?? false;
      if (req.method !== "GET" || !device || speculative) return;

      const referrer = referrerHost(headers.get("referer"), headers.get("host"));
      const insert = db
        .insert(clicks)
        .values({ linkId, device, referrer })
        .then(() => undefined)
        .catch((error: unknown) => console.error("Click not recorded:", error))
        .finally(() => pending.delete(insert));
      pending.add(insert);
    },
    async flush() {
      await Promise.all(pending);
    },
  };
}
