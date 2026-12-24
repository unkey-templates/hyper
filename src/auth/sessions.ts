import { HyperError, type Middleware } from "@hyper/core";
import { session, type SessionHandle, type SessionStore } from "@hyper/session";
import { and, eq, gt, lte, sql } from "drizzle-orm";
import { z } from "zod";
import type { Config } from "../config.ts";
import type { Db } from "../db/client.ts";
import { sessions } from "../db/schema.ts";

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const USER_ID = "userId";

/** Keeps sessions in Postgres, so every instance sees them and removing a user ends theirs. */
export function postgresSessions(db: Db): SessionStore {
  return {
    async get(id) {
      const [row] = await db
        .select({ data: sessions.data })
        .from(sessions)
        .where(and(eq(sessions.id, id), gt(sessions.expiresAt, sql`now()`)));
      return row?.data;
    },
    async set(id, data, ttlMs) {
      const userId = z.uuid().optional().parse(data[USER_ID]) ?? null;
      const values = { data, userId, expiresAt: new Date(Date.now() + ttlMs) };
      await db.delete(sessions).where(lte(sessions.expiresAt, sql`now()`));
      await db
        .insert(sessions)
        .values({ id, ...values })
        .onConflictDoUpdate({ target: sessions.id, set: values });
    },
    async destroy(id) {
      await db.delete(sessions).where(eq(sessions.id, id));
    },
  };
}

export function sessionCookie(db: Db, config: Config): Middleware {
  const secure = config.NODE_ENV === "production";
  return session({
    secret: config.SESSION_SECRET,
    store: postgresSessions(db),
    // Browsers accept a __Host- cookie only from this exact host, over HTTPS.
    cookieName: secure ? "__Host-hop" : "hop",
    secure,
    ttlMs: LIFETIME_MS,
    rolling: false,
  });
}

interface WithSession {
  readonly session?: SessionHandle;
}

function sessionOf(ctx: WithSession): SessionHandle {
  if (!ctx.session) throw new Error("This route needs the session middleware.");
  return ctx.session;
}

export const signedInUserId = (ctx: WithSession): string | undefined =>
  sessionOf(ctx).get<string>(USER_ID);

/** Starts a session under a new id, so a cookie planted before sign-in is worthless. */
export function signIn(ctx: WithSession, userId: string): void {
  const current = sessionOf(ctx);
  current.regenerate();
  current.set(USER_ID, userId);
}

export const signOut = (ctx: WithSession): void => sessionOf(ctx).destroy();

/** Rejects form posts from other sites. */
export const sameOrigin: Middleware = ({ req, next }) => {
  if (req.method === "GET" || req.method === "HEAD") return next();
  const site = req.headers.get("sec-fetch-site");
  const origin = req.headers.get("origin");
  const trusted = site
    ? site === "same-origin"
    : origin !== null && URL.canParse(origin) && new URL(origin).host === req.headers.get("host");
  if (trusted) return next();
  throw new HyperError({
    status: 403,
    code: "cross_site_request",
    message: "Request blocked.",
    why: "The form was not sent from this site.",
    fix: "Reload the page and try again.",
  });
};
