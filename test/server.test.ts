import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { SQL } from "bun";
import { sql } from "drizzle-orm";
import { loadConfig } from "../src/config.ts";
import { openDatabase } from "../src/db/client.ts";
import { clicks, links } from "../src/db/schema.ts";
import { CHROME, db, resetDatabase, testApp, testConfig } from "./helpers.ts";
import { testDatabaseUrl } from "./setup.ts";

const running: Bun.Subprocess[] = [];

beforeEach(resetDatabase);
afterEach(() => {
  for (const process of running.splice(0)) process.kill("SIGKILL");
});

/** Starts the real server as Unkey does: a port, a database URL, and a secret. */
async function start(databaseUrl: string) {
  const free = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = free;
  await free.stop();
  const server = Bun.spawn(["bun", "src/server.ts"], {
    env: {
      PATH: Bun.env.PATH,
      PORT: String(port),
      DATABASE_URL: databaseUrl,
      SESSION_SECRET: "test-secret-that-is-long-enough-to-pass",
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  running.push(server);
  const origin = `http://127.0.0.1:${port}`;
  await until("the server to start", () =>
    fetch(`${origin}/healthz`).then(
      () => true,
      () => false,
    ),
  );
  return { server, origin };
}

async function until(what: string, isDone: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 4_000;
  while (!(await isDone())) {
    if (Date.now() > deadline) throw new Error(`Waited too long for ${what}.`);
    await Bun.sleep(20);
  }
}

describe("the health check", () => {
  test("reports the database", async () => {
    const response = await testApp().request("/healthz");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "ok",
      checks: { database: { status: "pass" } },
    });
  });

  test("the process stays up and says so while the database is down", async () => {
    // Port 9 is closed, so every connection fails at once.
    const { server, origin } = await start("postgres://nobody:nothing@127.0.0.1:9/none");
    for (let i = 0; i < 3; i++) {
      const response = await fetch(`${origin}/healthz`);
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(JSON.parse(body)).toMatchObject({ checks: { database: { status: "fail" } } });
      expect(body).not.toContain("127.0.0.1");
    }
    const page = await fetch(`${origin}/some-link`);
    expect(page.status).toBe(500);
    expect(await page.text()).toContain("Something went wrong");
    expect(server.exitCode).toBeNull();
  });
});

test("SIGTERM finishes a slow request and saves its click before the process exits", async () => {
  await db.insert(links).values({ slug: "slow", url: "https://example.com/" });
  const { server, origin } = await start(testDatabaseUrl);

  // A lock on the table holds the request open until after the signal.
  const locker = new SQL(testDatabaseUrl, { max: 1 });
  const { promise: release, resolve: unlock } = Promise.withResolvers<void>();
  const { promise: locked, resolve: onLocked } = Promise.withResolvers<void>();
  const lock = locker.begin(async (tx) => {
    await tx`lock table links in access exclusive mode`;
    onLocked();
    await release;
  });
  await locked;

  const visit = fetch(`${origin}/slow`, { redirect: "manual", headers: { "user-agent": CHROME } });
  await until("the visit to reach the lock", async () => {
    const waiting = await db.execute(
      sql`select 1 from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'`,
    );
    return waiting.length > 0;
  });
  server.kill("SIGTERM");
  await Bun.sleep(200);
  expect(server.exitCode).toBeNull();
  unlock();
  await lock;
  await locker.close();

  expect((await visit).status).toBe(302);
  expect(await server.exited).toBe(143);
  expect(await db.$count(clicks)).toBe(1);
});

test("a failed query is logged without its parameters", async () => {
  const { db: unreachable, close } = openDatabase("postgres://nobody:nothing@127.0.0.1:9/none");
  const { request, logs } = testApp({ db: unreachable });
  expect((await request("/private-launch")).status).toBe(500);
  expect(JSON.stringify(logs)).toContain("in query: select");
  expect(JSON.stringify(logs.map((event) => event.err))).not.toContain("private-launch");
  await close();
});

describe("configuration", () => {
  test("has safe defaults", () => {
    const config = loadConfig({
      DATABASE_URL: "postgres://localhost/hop",
      SESSION_SECRET: "x".repeat(32),
      PUBLIC_URL: "",
    });
    expect(config).toMatchObject({ NODE_ENV: "production", PORT: 8080 });
    expect(config.PUBLIC_URL).toBeUndefined();
  });

  test.each([
    ["DATABASE_URL", ""],
    ["DATABASE_URL", "mysql://localhost/hop"],
    ["SESSION_SECRET", "too short"],
    ["PORT", "http"],
    ["PUBLIC_URL", "go.example.com"],
  ])("refuses %s=%p and names it", (name, value) => {
    expect(() => testConfig({ [name]: value })).toThrow(name);
  });
});

test("one log line per request, with the Unkey request id and no secrets", async () => {
  const { request, logs } = testApp();
  await request("/login?next=/app", {
    headers: { "x-unkey-request-id": "req_123", cookie: "hop=secret" },
  });
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({
    service: "hop",
    method: "GET",
    path: "/login",
    status: 200,
    unkey_request_id: "req_123",
  });
  expect(JSON.stringify(logs)).not.toContain("secret");
});

test("a dropped connection is replaced", async () => {
  const { db: pool, close } = openDatabase(testDatabaseUrl, { max: 2 });
  const app = testApp({ db: pool });
  expect((await app.request("/nothing")).status).toBe(404);
  await db.execute(
    "select pg_terminate_backend(pid) from pg_stat_activity where datname = current_database() and pid <> pg_backend_pid()",
  );
  await Bun.sleep(100);
  expect((await app.request("/nothing")).status).toBe(404);
  await close();
});
