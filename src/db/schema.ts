import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  index,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

// Cursors compare timestamps that have been through JavaScript, which keeps milliseconds.
const instant = () => timestamp({ withTimezone: true, precision: 3 });

export const role = pgEnum("role", ["owner", "member"]);
export const device = pgEnum("device", ["desktop", "mobile", "tablet", "other"]);

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  email: text().notNull().unique(),
  name: text().notNull(),
  passwordHash: text().notNull(),
  role: role().notNull().default("member"),
  createdAt: instant().notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text().primaryKey(),
    userId: uuid().references(() => users.id, { onDelete: "cascade" }),
    data: jsonb().$type<Record<string, unknown>>().notNull(),
    expiresAt: instant().notNull(),
  },
  (t) => [
    index("sessions_expires_at_idx").on(t.expiresAt),
    index("sessions_user_id_idx").on(t.userId),
  ],
);

export const invites = pgTable("invites", {
  id: uuid().primaryKey().defaultRandom(),
  tokenHash: text().notNull().unique("invites_token_hash_unique"),
  email: text().notNull().unique(),
  role: role().notNull(),
  invitedBy: uuid()
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expiresAt: instant().notNull(),
  createdAt: instant().notNull().defaultNow(),
});

export const links = pgTable(
  "links",
  {
    id: uuid().primaryKey().defaultRandom(),
    slug: text().notNull().unique(),
    url: text().notNull(),
    title: text(),
    /** Set when a teammate created the link in the dashboard. */
    createdByUserId: uuid().references(() => users.id, { onDelete: "set null" }),
    /** Set when an API caller created the link: the `subject` of the Unkey principal, never a key. */
    createdByApiSubject: text(),
    expiresAt: instant(),
    archivedAt: instant(),
    createdAt: instant().notNull().defaultNow(),
    updatedAt: instant()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("links_created_at_id_idx").on(t.createdAt, t.id),
    check(
      "links_one_creator",
      sql`num_nonnulls(${t.createdByUserId}, ${t.createdByApiSubject}) <= 1`,
    ),
  ],
);

export const clicks = pgTable(
  "clicks",
  {
    id: bigint({ mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    linkId: uuid()
      .notNull()
      .references(() => links.id, { onDelete: "cascade" }),
    /** The referring host, such as `news.ycombinator.com`. Never a full URL. */
    referrer: text(),
    device: device().notNull(),
    createdAt: instant().notNull().defaultNow(),
  },
  (t) => [
    index("clicks_link_id_created_at_idx").on(t.linkId, t.createdAt),
    index("clicks_created_at_idx").on(t.createdAt),
  ],
);
