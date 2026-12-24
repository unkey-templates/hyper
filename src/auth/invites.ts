import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/client.ts";
import { invites } from "../db/schema.ts";
import { createUser, type Role, type User } from "./users.ts";

export interface Invite {
  readonly id: string;
  readonly email: string;
  readonly role: Role;
  readonly expiresAt: Date;
}

const LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

const columns = {
  id: invites.id,
  email: invites.email,
  role: invites.role,
  expiresAt: invites.expiresAt,
};

const hashToken = (token: string): string =>
  new Bun.CryptoHasher("sha256").update(token).digest("hex");

const open = () => gt(invites.expiresAt, sql`now()`);

/** Creates an invite and returns its token. The database keeps only the hash of the token. */
export async function createInvite(
  db: Db,
  input: { email: string; role: Role; invitedBy: string },
): Promise<string> {
  const token = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url");
  const fresh = { tokenHash: hashToken(token), expiresAt: new Date(Date.now() + LIFETIME_MS) };
  await db
    .insert(invites)
    .values({ ...input, ...fresh })
    .onConflictDoUpdate({ target: invites.email, set: { ...input, ...fresh } });
  return token;
}

export async function findInvite(db: Db, token: string): Promise<Invite | undefined> {
  const [invite] = await db
    .select(columns)
    .from(invites)
    .where(and(eq(invites.tokenHash, hashToken(token)), open()));
  return invite;
}

export function listInvites(db: Db): Promise<Invite[]> {
  return db.select(columns).from(invites).where(open()).orderBy(asc(invites.createdAt));
}

export async function revokeInvite(db: Db, id: string): Promise<void> {
  await db.delete(invites).where(eq(invites.id, id));
}

/** Uses up the invite and creates the account. Returns undefined when the invite is not valid. */
export function acceptInvite(
  db: Db,
  token: string,
  input: { name: string; password: string },
): Promise<User | undefined> {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .delete(invites)
      .where(and(eq(invites.tokenHash, hashToken(token)), open()))
      .returning(columns);
    return invite && createUser(tx, { ...input, email: invite.email, role: invite.role });
  });
}
