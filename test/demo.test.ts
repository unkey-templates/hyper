import { describe, expect, test } from "bun:test";
import { readLinkForm, submit, visit } from "../src/demo/actions.ts";
import { type DemoState, sampleState } from "../src/demo/sample.ts";
import { demoCountries, demoOverview, demoStats, split } from "../src/demo/stats.ts";
import { openDatabase } from "../src/db/client.ts";
import { createLinkForm, parseForm } from "../src/web/forms.ts";
import { Browser, newUser, resetDatabase, signedIn, testApp } from "./helpers.ts";

const NOW = new Date("2026-06-10T15:00:00Z");
const state = sampleState(NOW);

const linkOf = ({ links }: DemoState, slug: string) => {
  const link = links.find((candidate) => candidate.slug === slug);
  if (!link) throw new Error(`No link ${slug}.`);
  return link;
};

describe("the demo for visitors", () => {
  test("opens without an account, a cookie, or a database", async () => {
    const { db, close } = openDatabase("postgres://nobody:nothing@127.0.0.1:9/none");
    const { request } = testApp({ db });
    for (const path of ["/demo", "/demo?status=archived&q=survey", "/demo/links/v4?days=90"]) {
      const response = await request(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("set-cookie")).toBeNull();
      const html = await response.text();
      expect(html).toContain("Interactive demo");
      expect(html).toContain('href="/login"');
      // Every link and form stays in the demo.
      expect(html).not.toMatch(/(?:href|action)="\/(?:app|v1|logout)/);
    }
    expect((await request("/demo/links/nope")).status).toBe(404);
    await close();
  });

  test("shows referrers, countries, and devices for a link", async () => {
    const html = await (await testApp().request("/demo/links/v4")).text();
    for (const text of ["news.ycombinator.com", "Germany", "Phone", "data:image/svg+xml,"]) {
      expect(html).toContain(text);
    }
  });

  test("filters by status and search", async () => {
    const { request } = testApp();
    const slugs = async (query: string) => {
      const html = await (await request(`/demo${query}`)).text();
      return [...html.matchAll(/href="\/demo\/links\/([^"]+)"/g)].map((match) => match[1]);
    };
    expect(await slugs("?q=PODCAST")).toEqual(["podcast"]);
    expect(await slugs("?status=expired")).toEqual(["early-bird", "beta"]);
    expect(await slugs("?status=nonsense")).toHaveLength(8);
  });

  test("the front page leads visitors to the demo and teammates to their links", async () => {
    await resetDatabase();
    const app = testApp();
    const visitor = await new Browser(app).get("/");
    expect(visitor.headers.get("location")).toBe("/demo");
    expect(await (await app.request("/login")).text()).toContain('href="/demo"');
    const teammate = await signedIn(app, await newUser());
    expect((await teammate.get("/")).headers.get("location")).toBe("/app");
  });

  test("opens no door to the dashboard or the API", async () => {
    const visitor = new Browser(testApp());
    await visitor.get("/demo");
    expect(visitor.cookie).toBe("");
    expect((await visitor.get("/app")).headers.get("location")).toBe("/login?next=%2Fapp");
    expect((await visitor.get("/v1/links")).status).toBe(401);
    expect((await visitor.post("/demo/links", { url: "example.com" })).status).toBe(404);
  });

  test("the script loads without server code", async () => {
    const { request } = testApp();
    const html = await (await request("/demo")).text();
    const path = /src="(\/assets\/demo\.[^"]+)"/.exec(html)?.[1] ?? "";
    const response = await request(path);
    expect(response.status).toBe(200);
    const script = await response.text();
    expect(script).not.toMatch(/ZodError|drizzle|SESSION_SECRET|DATABASE_URL/);
    expect(script.length).toBeLessThan(80_000);
    expect(await (await request("/login")).text()).not.toContain("/assets/demo.");
  });
});

describe("the sample numbers", () => {
  test("agree with each other", () => {
    for (const link of state.links) {
      for (const days of [7, 30, 90]) {
        const { total, daily, referrers, devices } = demoStats(link, days, NOW);
        const sum = (rows: readonly { clicks: number }[]) =>
          rows.reduce((all, { clicks }) => all + clicks, 0);
        expect(daily).toHaveLength(days);
        expect(daily.at(-1)?.date).toBe("2026-06-10");
        for (const rows of [daily, referrers, devices, demoCountries(link, days)]) {
          expect(sum(rows)).toBe(total);
        }
      }
    }
    expect(demoOverview(state, 30)).toMatchObject({ activeLinks: 8 });
  });

  test("splitting keeps the total", () => {
    expect(split(7, { a: 1, b: 1, c: 1 }).reduce((all, { clicks }) => all + clicks, 0)).toBe(7);
    expect(split(0, { a: 1 })).toEqual([]);
    expect(split(0, {})).toEqual([]);
  });
});

describe("changes in the tab", () => {
  test("a visitor makes, clicks, edits, archives, and deletes a link", () => {
    const run = (from: DemoState, action: string, values = {}) => {
      const outcome = submit(from, action, values);
      if (!outcome || "form" in outcome) throw new Error("The form was rejected.");
      return outcome;
    };
    const created = run(state, "/demo/links", { url: "example.com/a", slug: "Mine", title: "" });
    expect(created.path).toBe("/demo/links/mine");
    expect(created.state.links[0]).toMatchObject({ url: "https://example.com/a", title: null });
    expect(demoStats(linkOf(created.state, "mine"), 30, NOW)).toMatchObject({
      total: 0,
      referrers: [],
    });

    const clicked = visit(created.state, "mine");
    const link = linkOf(clicked.state, "mine");
    expect(demoStats(link, 7, NOW)).toMatchObject({
      total: 1,
      referrers: [{ referrer: null, clicks: 1 }],
      devices: [{ device: "desktop", clicks: 1 }],
    });

    const edited = run(clicked.state, "/demo/links/mine", { url: "example.com/b", title: "B" });
    expect(linkOf(edited.state, "mine")).toMatchObject({ title: "B", status: "active" });
    const archived = run(edited.state, "/demo/links/mine/archive", { archived: "true" });
    expect(linkOf(archived.state, "mine").status).toBe("archived");
    expect(visit(archived.state, "mine").state).toBe(archived.state);
    expect(run(archived.state, "/demo/links/mine/delete").state.links).toHaveLength(11);
    expect(state.links).toHaveLength(11);
  });

  test("an empty slug gets a random one", () => {
    const outcome = submit(state, "/demo/links", { url: "example.com", slug: "" });
    expect(outcome && "path" in outcome && outcome.path).toMatch(/^\/demo\/links\/[a-z2-9]{7}$/);
  });

  test("a taken slug and a loop are errors on the form", () => {
    expect(readLinkForm({ url: "example.com", slug: "v4" }, state.links)).toMatchObject({
      form: { errors: { slug: "Another link uses this slug." } },
    });
    expect(readLinkForm({ url: "go.fieldnote.example/v4" }, state.links)).toMatchObject({
      form: { errors: { url: "A link cannot point back at this site." } },
    });
  });

  test.each<Record<string, string>>([
    { url: "" },
    { url: "javascript:alert(1)" },
    { url: "ftp://example.com" },
    { url: "https://" },
    { url: "https://me:secret@example.com" },
    { url: `example.com/${"x".repeat(2048)}` },
    { url: "example.com", slug: "a" },
    { url: "example.com", slug: "x".repeat(51) },
    { url: "example.com", slug: "no spaces" },
    { url: "example.com", slug: "app" },
    { url: "example.com", title: "x".repeat(121) },
    { url: "example.com", expiresOn: "2020-01-01" },
    { url: "example.com", expiresOn: "nonsense" },
    { url: " example.com/ok ", slug: " Fine ", title: " Fine ", expiresOn: "2099-01-31" },
  ])("%p gets the same answer as in the dashboard", (values) => {
    const real = parseForm(createLinkForm, values);
    const demo = readLinkForm(values, []);
    expect(demo.ok).toBe(real.ok);
    if (!real.ok && !demo.ok) expect(demo.form.errors).toEqual({ ...real.form.errors });
    if (real.ok && demo.ok) {
      expect(demo.data).toEqual({
        url: real.data.url,
        slug: real.data.slug,
        title: real.data.title ?? null,
        expiresAt: real.data.expiresOn ?? null,
      });
    }
  });
});
