import { memoryDrain } from "@hyper/log";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { createApp } from "../src/app.ts";
import { createUser, type Role, type User } from "../src/auth/users.ts";
import { type Config, loadConfig } from "../src/config.ts";
import type { Db } from "../src/db/client.ts";
import { clicks, invites, links, sessions, users } from "../src/db/schema.ts";
import { linkSchema } from "../src/links/schemas.ts";
import { db } from "./setup.ts";

export { db };
export const ORIGIN = "http://hop.test";
export const PASSWORD = "a long enough password";
export const CHROME =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36";

const apps: ReturnType<typeof createApp>[] = [];

export async function resetDatabase(): Promise<void> {
  // Clicks are saved in the background, so wait for the ones an earlier test left behind.
  await Promise.all(apps.splice(0).map((app) => app.build().dispose()));
  await db.execute(sql`truncate ${users}, ${sessions}, ${invites}, ${links}, ${clicks}`);
}

export function testConfig(env: Record<string, string> = {}): Config {
  return loadConfig({
    NODE_ENV: "test",
    DATABASE_URL: "postgres://unused.test/hop",
    SESSION_SECRET: "test-secret-that-is-long-enough-to-pass",
    ...env,
  });
}

/** The app with its logs in memory. Requests go through the same code as over HTTP. */
export function testApp(options: { env?: Record<string, string>; db?: Db } = {}) {
  const drain = memoryDrain();
  const app = createApp({
    config: testConfig(options.env),
    db: options.db ?? db,
    logDrains: [drain],
  });
  const request = (path: string, init: RequestInit = {}): Promise<Response> => {
    const headers = new Headers(init.headers);
    if (!headers.has("host")) headers.set("host", new URL(ORIGIN).host);
    return Promise.resolve(app.fetch(new Request(ORIGIN + path, { ...init, headers })));
  };
  apps.push(app);
  return { app, logs: drain.events, request };
}

export type TestApp = ReturnType<typeof testApp>;

/** The header the Unkey gateway adds after it checks a key. */
export function principal(
  permissions: readonly string[] = ["links.read", "links.write"],
  subject = "customer_1",
): Record<string, string> {
  return {
    "x-unkey-principal": JSON.stringify({
      version: "v1",
      subject,
      type: "API_KEY",
      identity: { externalId: subject, meta: {} },
      source: { key: { keyId: "key_1", keySpaceId: "ks_1", meta: {}, permissions } },
    }),
  };
}

/** Calls the API as the gateway would pass the request on. */
export function api({ request }: TestApp, headers = principal()) {
  return (method: string, path: string, body?: unknown): Promise<Response> =>
    request(path, {
      method,
      headers: { ...headers, ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
}

/** A browser: it keeps cookies and sends forms the way a same-site page does. */
export class Browser {
  readonly #request: TestApp["request"];
  #cookie = "";

  constructor({ request }: TestApp) {
    this.#request = request;
  }

  async #send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    if (this.#cookie) headers.set("cookie", this.#cookie);
    headers.set("user-agent", CHROME);
    const response = await this.#request(path, { ...init, headers, redirect: "manual" });
    for (const cookie of response.headers.getSetCookie()) {
      this.#cookie = cookie.includes("Max-Age=0") ? "" : (cookie.split(";")[0] ?? "");
    }
    return response;
  }

  get cookie(): string {
    return this.#cookie;
  }

  useCookie(cookie: string): void {
    this.#cookie = cookie;
  }

  get(path: string): Promise<Response> {
    return this.#send(path);
  }

  post(
    path: string,
    fields: Record<string, string> = {},
    headers: Record<string, string> = { "sec-fetch-site": "same-origin" },
  ): Promise<Response> {
    return this.#send(path, { method: "POST", headers, body: new URLSearchParams(fields) });
  }
}

export function newUser(role: Role = "owner", email = `${role}@example.com`): Promise<User> {
  return createUser(db, { email, name: `Test ${role}`, password: PASSWORD, role });
}

export async function signedIn(app: TestApp, user: User): Promise<Browser> {
  const browser = new Browser(app);
  const response = await browser.post("/login", { email: user.email, password: PASSWORD });
  if (response.status !== 303) throw new Error(`Sign-in answered ${response.status}.`);
  return browser;
}

export async function readLink(response: Response) {
  return linkSchema.parse(await response.json());
}

const problemSchema = z.object({
  code: z.string(),
  details: z.object({ issues: z.array(z.object({ path: z.array(z.string()) })) }).optional(),
});

export async function readProblem(response: Response) {
  return problemSchema.parse(await response.json());
}
