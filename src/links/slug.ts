import { randomInt } from "node:crypto";
import { z } from "zod";

/** First path segments the app itself serves. A test checks this list against the real routes. */
export const RESERVED_SLUGS: ReadonlySet<string> = new Set([
  "app",
  "assets",
  "docs",
  "healthz",
  "invite",
  "login",
  "logout",
  "v1",
]);

export const slugSchema = z
  .string()
  .min(2, "Use at least 2 characters.")
  .max(50, "Use at most 50 characters.")
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Use lowercase letters, numbers, and single hyphens.")
  .refine((slug) => !RESERVED_SLUGS.has(slug), "This slug is reserved.");

// No vowels, so no words. No 0, 1, or l, so a slug survives being read aloud.
const ALPHABET = "23456789bcdfghjkmnpqrstvwxyz";
const LENGTH = 7;

export function randomSlug(): string {
  return Array.from({ length: LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
}
