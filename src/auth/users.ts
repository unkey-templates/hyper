import { asc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "../db/client.ts";
import { role, sessions, users } from "../db/schema.ts";
import { storableText } from "../db/text.ts";
import { hashPassword, verifyPassword } from "./passwords.ts";

export type Role = (typeof role.enumValues)[number];

export interface User {
  readonly id: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
}

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter an email address."))
  .pipe(z.string().max(254));

export const nameSchema = storableText
  .trim()
  .min(1, "Enter a name.")
  .max(80, "Use at most 80 characters.");

export const roleSchema = z.enum(role.enumValues);

const columns = { id: users.id, email: users.email, name: users.name, role: users.role };

export async function createUser(
  db: Pick<Db, "insert">,
  input: { email: string; name: string; password: string; role: Role },
): Promise<User> {
  const { password, ...fields } = input;
  const [user] = await db
    .insert(users)
    .values({ ...fields, passwordHash: await hashPassword(password) })
    .returning(columns);
  if (!user) throw new Error("The insert returned no user.");
  return user;
}

export async function findUser(db: Db, id: string): Promise<User | undefined> {
  const [user] = await db.select(columns).from(users).where(eq(users.id, id));
  return user;
}

export async function emailInUse(db: Db, email: string): Promise<boolean> {
  return (await db.$count(users, eq(users.email, email))) > 0;
}

export async function hasUsers(db: Db): Promise<boolean> {
  const [row] = await db
    .select({ one: sql`1` })
    .from(users)
    .limit(1);
  return row !== undefined;
}

export function listUsers(db: Db): Promise<User[]> {
  return db.select(columns).from(users).orderBy(asc(users.createdAt));
}

/** Returns the user when the email and password match. */
export async function authenticate(
  db: Db,
  email: string,
  password: string,
): Promise<User | undefined> {
  const [found] = await db
    .select({ ...columns, passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.email, email));
  if (!(await verifyPassword(password, found?.passwordHash)) || !found) return undefined;
  const { passwordHash: _hash, ...user } = found;
  return user;
}

/** Sets the password and signs the user out everywhere. */
export async function changePassword(db: Db, userId: string, password: string): Promise<void> {
  const passwordHash = await hashPassword(password);
  await db.transaction(async (tx) => {
    await tx.update(users).set({ passwordHash }).where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
  });
}

/** Deletes the user and their sessions. Their links stay. */
export async function removeUser(db: Db, id: string): Promise<void> {
  await db.delete(users).where(eq(users.id, id));
}
