import { HyperError } from "@hyper/core";
import { and, desc, eq, gt, ilike, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { links, users } from "../db/schema.ts";
import type { LinkStatus } from "./constants.ts";
import { randomSlug } from "./slug.ts";

type Row = typeof links.$inferSelect;

export interface Creator {
  readonly type: "user" | "api";
  readonly id: string;
}

export interface Link {
  readonly id: string;
  readonly slug: string;
  readonly url: string;
  readonly title: string | null;
  readonly status: LinkStatus;
  readonly createdBy: Creator | null;
  readonly expiresAt: Date | null;
  readonly archivedAt: Date | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface NewLink {
  readonly url: string;
  readonly slug?: string | undefined;
  readonly title?: string | undefined;
  readonly expiresAt?: Date | undefined;
}

export interface LinkPatch {
  readonly url?: string | undefined;
  readonly title?: string | null | undefined;
  readonly expiresAt?: Date | null | undefined;
  readonly archived?: boolean | undefined;
}

export interface LinkFilter {
  readonly limit: number;
  readonly cursor?: string | undefined;
  readonly q?: string | undefined;
  readonly status?: LinkStatus | undefined;
}

export class SlugTakenError extends HyperError {
  constructor(slug: string) {
    super({
      status: 409,
      code: "slug_taken",
      message: "Slug already in use.",
      why: `Another link uses "${slug}".`,
      fix: "Pick a different slug, or leave it out to get a random one.",
    });
  }
}

function statusOf(row: Pick<Row, "archivedAt" | "expiresAt">): LinkStatus {
  if (row.archivedAt) return "archived";
  if (row.expiresAt && row.expiresAt.getTime() <= Date.now()) return "expired";
  return "active";
}

function creatorOf(row: Row): Creator | null {
  if (row.createdByUserId) return { type: "user", id: row.createdByUserId };
  if (row.createdByApiSubject) return { type: "api", id: row.createdByApiSubject };
  return null;
}

function toLink(row: Row): Link {
  const { createdByUserId: _user, createdByApiSubject: _subject, ...link } = row;
  return { ...link, status: statusOf(row), createdBy: creatorOf(row) };
}

const RANDOM_SLUG_ATTEMPTS = 5;

export async function createLink(db: Db, input: NewLink, creator: Creator): Promise<Link> {
  const attempts = input.slug ? 1 : RANDOM_SLUG_ATTEMPTS;
  let slug = input.slug ?? randomSlug();
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const [row] = await db
      .insert(links)
      .values({
        slug,
        url: input.url,
        title: input.title ?? null,
        expiresAt: input.expiresAt ?? null,
        createdByUserId: creator.type === "user" ? creator.id : null,
        createdByApiSubject: creator.type === "api" ? creator.id : null,
      })
      .onConflictDoNothing({ target: links.slug })
      .returning();
    if (row) return toLink(row);
    if (attempt < attempts) slug = randomSlug();
  }
  throw new SlugTakenError(slug);
}

export async function findLink(db: Db, id: string): Promise<Link | undefined> {
  const [row] = await db.select().from(links).where(eq(links.id, id));
  return row && toLink(row);
}

export async function findLinkBySlug(db: Db, slug: string): Promise<Link | undefined> {
  const [row] = await db.select().from(links).where(eq(links.slug, slug));
  return row && toLink(row);
}

export async function updateLink(
  db: Db,
  id: string,
  { archived, ...fields }: LinkPatch,
): Promise<Link | undefined> {
  const [row] = await db
    .update(links)
    .set({
      ...fields,
      // Archiving an archived link keeps the first date.
      ...(archived === true && { archivedAt: sql`coalesce(${links.archivedAt}, now())` }),
      ...(archived === false && { archivedAt: null }),
    })
    .where(eq(links.id, id))
    .returning();
  return row && toLink(row);
}

/** Deletes the link and its clicks. Returns false when there was no such link. */
export async function deleteLink(db: Db, id: string): Promise<boolean> {
  const rows = await db.delete(links).where(eq(links.id, id)).returning({ id: links.id });
  return rows.length > 0;
}

const live = () => or(isNull(links.expiresAt), gt(links.expiresAt, sql`now()`));

const STATUS_FILTERS: Record<LinkStatus, () => ReturnType<typeof and>> = {
  active: () => and(isNull(links.archivedAt), live()),
  expired: () => and(isNull(links.archivedAt), lte(links.expiresAt, sql`now()`)),
  archived: () => isNotNull(links.archivedAt),
};

export const hasStatus = (status: LinkStatus) => STATUS_FILTERS[status]();

const cursorSchema = z.tuple([z.iso.datetime(), z.uuid()]);

function encodeCursor(link: Link): string {
  return Buffer.from(JSON.stringify([link.createdAt, link.id])).toString("base64url");
}

function decodeCursor(cursor: string): z.infer<typeof cursorSchema> | undefined {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString()));
  } catch {
    return undefined;
  }
}

export const isCursor = (cursor: string): boolean => decodeCursor(cursor) !== undefined;

function matches(q: string) {
  const pattern = `%${q.replace(/[\\%_]/g, "\\$&")}%`;
  return or(ilike(links.slug, pattern), ilike(links.title, pattern), ilike(links.url, pattern));
}

function after(cursor: string) {
  const position = decodeCursor(cursor);
  if (!position) {
    throw new HyperError({
      status: 400,
      code: "invalid_cursor",
      message: "Cursor is not valid.",
      fix: "Pass `nextCursor` from the previous page unchanged, or leave it out.",
    });
  }
  const [createdAt, id] = position;
  return sql`(${links.createdAt}, ${links.id}) < (${createdAt}::timestamptz, ${id}::uuid)`;
}

/** Lists links, newest first. */
export async function listLinks(
  db: Db,
  { limit, cursor, q, status }: LinkFilter,
): Promise<{ links: Link[]; nextCursor: string | null }> {
  const rows = await db
    .select()
    .from(links)
    .where(
      and(
        status && hasStatus(status),
        q ? matches(q) : undefined,
        cursor ? after(cursor) : undefined,
      ),
    )
    .orderBy(desc(links.createdAt), desc(links.id))
    .limit(limit + 1);
  const page = rows.slice(0, limit).map(toLink);
  const last = page.at(-1);
  return { links: page, nextCursor: rows.length > limit && last ? encodeCursor(last) : null };
}

/** The name to show for whoever made a link. */
export async function creatorName(db: Db, creator: Creator | null): Promise<string> {
  if (!creator) return "a former teammate";
  if (creator.type === "api") return `API (${creator.id})`;
  const [user] = await db.select({ name: users.name }).from(users).where(eq(users.id, creator.id));
  return user?.name ?? "a former teammate";
}
