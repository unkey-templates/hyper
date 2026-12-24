import { SQL } from "bun";
import { afterAll } from "bun:test";
import { openDatabase } from "../src/db/client.ts";
import { migrateDatabase } from "../src/db/migrate.ts";

const server = Bun.env.TEST_DATABASE_URL || "postgres://postgres:postgres@127.0.0.1:5432/postgres";
const name = "hop_test";

// The tests delete every row, so they run in a database of their own that is made fresh each time.
const admin = new SQL(server, { max: 1 });
await admin.unsafe(`drop database if exists ${name} with (force)`);
await admin.unsafe(`create database ${name}`);
await admin.close();

const url = new URL(server);
url.pathname = `/${name}`;
await migrateDatabase(url.href);

export const testDatabaseUrl = url.href;
export const { db, close } = openDatabase(testDatabaseUrl);

afterAll(close);
