import { SQL } from "bun";
import { DrizzleQueryError } from "drizzle-orm";
import { type BunSQLDatabase, drizzle } from "drizzle-orm/bun-sql";
import * as schema from "./schema.ts";

export type Db = BunSQLDatabase<typeof schema>;

/**
 * Opens the connection pool. Bun connects on the first query, so the server starts, and
 * /healthz answers, while Postgres is down.
 */
export function openDatabase(url: string, options: { max?: number } = {}) {
  const client = new SQL(url, {
    max: options.max ?? 10,
    // PgBouncer in transaction mode can move each statement to a different server connection.
    prepare: false,
    connectionTimeout: 5,
    idleTimeout: 60,
  });
  const db: Db = drizzle({ client, schema, casing: "snake_case" });
  return { db, close: () => client.close({ timeout: 5 }) };
}

const UNIQUE_VIOLATION = "23505";

export function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof DrizzleQueryError &&
    error.cause instanceof SQL.PostgresError &&
    error.cause.errno === UNIQUE_VIOLATION
  );
}
