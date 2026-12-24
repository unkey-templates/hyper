import { beforeEach, describe, expect, test } from "bun:test";
import { z } from "zod";
import { linkPageSchema, linkStatsSchema } from "../src/links/schemas.ts";
import {
  api,
  newUser,
  principal,
  readLink,
  readProblem,
  resetDatabase,
  signedIn,
  testApp,
} from "./helpers.ts";

const url = "https://example.com/";
const MISSING = "/v1/links/00000000-0000-4000-8000-000000000000";

beforeEach(resetDatabase);

describe("who may call", () => {
  test.each<[string, Record<string, string>]>([
    ["no principal", {}],
    ["a principal that is not JSON", { "x-unkey-principal": "nope" }],
    ["a principal of another type", { "x-unkey-principal": '{"subject":"x","type":"JWT"}' }],
    ["a raw API key and no gateway", { authorization: "Bearer unkey_123" }],
  ])("%s is turned away from every route", async (_name, headers) => {
    const call = api(testApp(), headers);
    for (const [method, path] of [
      ["GET", "/v1/links"],
      ["GET", MISSING],
      ["DELETE", MISSING],
      ["GET", `${MISSING}/stats`],
    ] as const) {
      const response = await call(method, path);
      expect(response.status).toBe(401);
      expect((await readProblem(response)).code).toBe("missing_principal");
    }
  });

  test("reading and writing take separate permissions", async () => {
    const app = testApp();
    const reader = api(app, principal(["links.read"]));
    const writer = api(app, principal(["links.write"]));
    expect((await reader("GET", "/v1/links")).status).toBe(200);
    expect((await reader("POST", "/v1/links", { url })).status).toBe(403);
    expect((await reader("DELETE", MISSING)).status).toBe(403);
    expect((await writer("GET", "/v1/links")).status).toBe(403);
    expect((await writer("POST", "/v1/links", { url })).status).toBe(201);
  });

  test("a dashboard session does not open the API", async () => {
    const app = testApp();
    const browser = await signedIn(app, await newUser());
    expect((await browser.get("/v1/links")).status).toBe(401);
  });
});

test("a link goes through its whole life", async () => {
  const call = api(testApp());

  const created = await call("POST", "/v1/links", { url, slug: "launch", title: " Launch " });
  expect(created.status).toBe(201);
  const link = await readLink(created);
  expect(created.headers.get("location")).toBe(`/v1/links/${link.id}`);
  expect(link).toMatchObject({
    slug: "launch",
    shortUrl: "http://hop.test/launch",
    title: "Launch",
    status: "active",
    createdBy: { type: "api", id: "customer_1" },
  });

  const path = `/v1/links/${link.id}`;
  expect(await readLink(await call("GET", path))).toEqual(link);
  const page = linkPageSchema.parse(await (await call("GET", "/v1/links")).json());
  expect(page).toEqual({ data: [link], nextCursor: null });

  const archived = await readLink(await call("PATCH", path, { archived: true, title: null }));
  expect(archived).toMatchObject({ status: "archived", title: null, url });
  const again = await readLink(await call("PATCH", path, { archived: true }));
  expect(again.archivedAt).toBe(archived.archivedAt);

  const stats = linkStatsSchema.parse(await (await call("GET", `${path}/stats?days=7`)).json());
  expect(stats).toMatchObject({ days: 7, total: 0 });

  expect((await call("DELETE", path)).status).toBe(204);
  for (const [method, target] of [
    ["GET", path],
    ["DELETE", path],
    ["GET", `${path}/stats`],
  ] as const) {
    expect((await call(method, target)).status).toBe(404);
  }
  expect((await call("PATCH", path, { title: "x" })).status).toBe(404);
});

test.each([
  ["no destination", {}, "url"],
  ["text that is not a URL", { url: "https://" }, "url"],
  ["a script URL", { url: "javascript:alert(1)" }, "url"],
  ["a password in the URL", { url: "https://user:pass@example.com" }, "url"],
  ["a reserved slug", { url, slug: "login" }, "slug"],
  ["an expiry in the past", { url, expiresAt: "2020-01-01T00:00:00Z" }, "expiresAt"],
  ["a title Postgres cannot store", { url, title: "a\0b" }, "title"],
  ["a field that does not exist", { url, clicks: 5 }, ""],
])("rejects %s", async (_name, body, field) => {
  const response = await api(testApp())("POST", "/v1/links", body);
  expect(response.status).toBe(400);
  expect(response.headers.get("content-type")).toContain("application/problem+json");
  expect(response.headers.get("cache-control")).toBe("no-store");
  const problem = await readProblem(response);
  expect(problem.code).toBe("validation_failed");
  expect(problem.details?.issues[0]?.path).toEqual(field ? [field] : []);
});

test("a taken slug is a conflict, also when two callers race for it", async () => {
  const call = api(testApp());
  const statuses = await Promise.all(
    Array.from(
      { length: 5 },
      async () => (await call("POST", "/v1/links", { url, slug: "one" })).status,
    ),
  );
  expect(statuses.toSorted()).toEqual([201, 409, 409, 409, 409]);
});

test("a destination in another script is stored in a form browsers can follow", async () => {
  const app = testApp();
  const body = { url: "https://例え.example/日本 語", slug: "ja" };
  const link = await readLink(await api(app)("POST", "/v1/links", body));
  expect(link.url).toBe("https://xn--r8jz45g.example/%E6%97%A5%E6%9C%AC%20%E8%AA%9E");
  expect((await app.request("/ja")).headers.get("location")).toBe(link.url);
});

test("a link cannot point back at the short domain", async () => {
  const call = api(testApp({ env: { PUBLIC_URL: "https://go.example.com" } }));
  const loop = await call("POST", "/v1/links", { url: "https://go.example.com/other" });
  expect(loop.status).toBe(400);
  expect((await readProblem(loop)).code).toBe("redirect_loop");
  const link = await readLink(await call("POST", "/v1/links", { url }));
  expect(link.shortUrl).toStartWith("https://go.example.com/");
});

test("short URLs use HTTPS behind the gateway", async () => {
  const call = api(testApp(), { ...principal(), "x-forwarded-proto": "https" });
  const link = await readLink(await call("POST", "/v1/links", { url }));
  expect(link.shortUrl).toBe(`https://hop.test/${link.slug}`);
});

test("list options are checked", async () => {
  const call = api(testApp());
  for (const query of ["limit=0", "limit=101", "q=%00", "status=lost", "page=2"]) {
    expect((await call("GET", `/v1/links?${query}`)).status).toBe(400);
  }
  const bad = await call("GET", "/v1/links?cursor=nonsense");
  expect((await readProblem(bad)).code).toBe("invalid_cursor");
});

describe("the OpenAPI document", () => {
  const documentSchema = z.object({
    openapi: z.string(),
    paths: z.record(z.string(), z.unknown()),
    security: z.unknown(),
    components: z.object({
      schemas: z.record(z.string(), z.unknown()),
      securitySchemes: z.unknown(),
    }),
  });
  const document = async () =>
    documentSchema.parse(await (await testApp().request("/openapi.json")).json());

  test("describes the API the Unkey gateway checks, and nothing else", async () => {
    const doc = await document();
    expect(doc.openapi).toBe("3.1.0");
    expect(Object.keys(doc.paths)).toEqual(["/v1/links", "/v1/links/{id}", "/v1/links/{id}/stats"]);
    expect(doc.security).toEqual([{ unkey: [] }]);
    expect(doc.components.securitySchemes).toMatchObject({
      unkey: { type: "http", scheme: "bearer" },
    });
  });

  test("has a definition for every reference", async () => {
    const doc = await document();
    const refs = JSON.stringify(doc).matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g);
    for (const [, name] of refs) expect(doc.components.schemas).toHaveProperty(name ?? "");
  });

  test("uses only patterns the gateway can run", async () => {
    // The gateway runs patterns with RE2, which has no lookaheads, lookbehinds, or backreferences.
    const patterns = JSON.stringify(await document()).matchAll(/"pattern":"((?:[^"\\]|\\.)*)"/g);
    let checked = 0;
    for (const [, pattern] of patterns) {
      expect(pattern).not.toMatch(/\(\?<?[=!]|\\\\[1-9]/);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});
