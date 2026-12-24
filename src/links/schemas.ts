import { z } from "zod";
import { device } from "../db/schema.ts";
import { storableText } from "../db/text.ts";
import { slugSchema } from "./slug.ts";

export const LINK_STATUSES = ["active", "expired", "archived"] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

// Normalized, so a URL with other scripts or spaces is still valid in a Location header.
export const destinationSchema = z
  .url({ protocol: /^https?$/, normalize: true, error: "Enter a full http or https URL." })
  .max(2048, "Use at most 2048 characters.")
  .refine((url) => {
    // Zod runs this check even when the URL is not valid.
    const parsed = URL.parse(url);
    return !parsed || (parsed.username === "" && parsed.password === "");
  }, "Remove the username and password from the URL.");

export const titleSchema = storableText.trim().min(1).max(120, "Use at most 120 characters.");

export const searchSchema = storableText.trim().max(100);

export const expirySchema = z.iso
  .datetime({ offset: true, error: "Use an ISO 8601 date and time, such as 2030-01-31T00:00:00Z." })
  .refine((value) => Date.parse(value) > Date.now(), "Pick a time in the future.");

export const idParams = z.object({ id: z.uuid() });

export const createLinkSchema = z.strictObject({
  url: destinationSchema.describe("Where the short link goes."),
  slug: slugSchema.optional().describe("The path of the short link. Random when omitted."),
  title: titleSchema.optional().describe("A note for your team. Visitors never see it."),
  expiresAt: expirySchema.optional().describe("When the link stops redirecting."),
});

export const updateLinkSchema = z
  .strictObject({
    url: destinationSchema.optional(),
    title: titleSchema.nullable().optional(),
    expiresAt: expirySchema.nullable().optional(),
    archived: z.boolean().optional().describe("Archived links stop redirecting."),
  })
  .refine((patch) => Object.keys(patch).length > 0, "Send at least one field.");

export const listLinksSchema = z.strictObject({
  limit: z.coerce.number().int().min(1).max(100).default(20),
  cursor: z.string().max(200).optional().describe("`nextCursor` from the previous page."),
  q: searchSchema.optional().describe("Matches the slug, title, or URL."),
  status: z.enum(LINK_STATUSES).optional(),
});

export const statsQuerySchema = z.strictObject({
  days: z.coerce.number().int().min(1).max(90).default(30),
});

export const linkSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  shortUrl: z.url(),
  url: z.url(),
  title: z.string().nullable(),
  status: z.enum(LINK_STATUSES),
  createdBy: z
    .object({
      type: z.enum(["user", "api"]),
      id: z.string().describe("The user id, or the subject of the Unkey principal."),
    })
    .nullable(),
  expiresAt: z.iso.datetime().nullable(),
  archivedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});

export const linkPageSchema = z.object({
  data: z.array(linkSchema),
  nextCursor: z.string().nullable(),
});

export const linkStatsSchema = z.object({
  days: z.number().int(),
  total: z.number().int(),
  previousTotal: z.number().int().describe("Clicks in the window of the same length before this."),
  daily: z.array(z.object({ date: z.iso.date(), clicks: z.number().int() })),
  referrers: z.array(
    z.object({
      referrer: z.string().nullable().describe("Null when the browser sent no referrer."),
      clicks: z.number().int(),
    }),
  ),
  devices: z.array(z.object({ device: z.enum(device.enumValues), clicks: z.number().int() })),
});

export type LinkStats = z.infer<typeof linkStatsSchema>;
