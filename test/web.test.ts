import { beforeEach, describe, expect, test } from "bun:test";
import { eq } from "drizzle-orm";
import { invites, links, sessions, users } from "../src/db/schema.ts";
import {
  Browser,
  db,
  newUser,
  PASSWORD,
  resetDatabase,
  signedIn,
  type TestApp,
  testApp,
} from "./helpers.ts";

beforeEach(resetDatabase);

const location = (response: Response): string | null => response.headers.get("location");

describe("signing in", () => {
  test("the dashboard sends visitors to sign in and then back", async () => {
    await newUser("member");
    const browser = new Browser(testApp());
    const bounced = await browser.get("/app/team?x=1");
    expect(bounced.status).toBe(303);
    expect(location(bounced)).toBe("/login?next=%2Fapp%2Fteam%3Fx%3D1");

    const form = { email: " MEMBER@example.com ", password: PASSWORD, next: "/app/team?x=1" };
    const signedInResponse = await browser.post("/login", form);
    expect(location(signedInResponse)).toBe("/app/team?x=1");
    expect((await browser.get("/app/team")).status).toBe(200);
  });

  test.each(["https://evil.example", "//evil.example", "/\\evil.example", "/appevil", "/login"])(
    "never redirects to %p",
    async (next) => {
      const user = await newUser();
      const browser = new Browser(testApp());
      const response = await browser.post("/login", {
        email: user.email,
        password: PASSWORD,
        next,
      });
      expect(location(response)).toBe("/app");
    },
  );

  test("a wrong password and an unknown email get the same answer", async () => {
    const user = await newUser();
    const browser = new Browser(testApp());
    const attempt = async (email: string) => {
      const response = await browser.post("/login", { email, password: "wrong password here" });
      return [response.status, (await response.text()).replaceAll(email, "")];
    };
    const wrong = await attempt(user.email);
    expect(wrong[0]).toBe(401);
    expect(wrong[1]).toContain("do not match");
    expect(wrong[1]).not.toContain("wrong password here");
    expect(await attempt("nobody@example.com")).toEqual(wrong);
  });

  test("signing in replaces the session id, and signing out ends the session", async () => {
    const app = testApp();
    const user = await newUser();
    const browser = await signedIn(app, user);
    const first = browser.cookie;
    await browser.post("/login", { email: user.email, password: PASSWORD });
    const second = browser.cookie;
    expect(second).not.toBe(first);

    await browser.post("/logout");
    expect(browser.cookie).toBe("");
    for (const stale of [first, second]) {
      browser.useCookie(stale);
      expect((await browser.get("/app")).status).toBe(303);
    }
    expect(await db.$count(sessions)).toBe(0);
  });

  test("the cookie is safe in production", async () => {
    const user = await newUser();
    const app = testApp({ env: { NODE_ENV: "production" } });
    const response = await new Browser(app).post("/login", {
      email: user.email,
      password: PASSWORD,
    });
    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toStartWith("__Host-hop=");
    for (const flag of ["Secure", "HttpOnly", "SameSite=Lax", "Path=/"]) {
      expect(cookie).toContain(flag);
    }
  });

  test("changing the password signs out every other session", async () => {
    const app = testApp();
    const user = await newUser();
    const [here, elsewhere] = [await signedIn(app, user), await signedIn(app, user)];
    const change = (currentPassword: string) =>
      here.post("/app/account", { currentPassword, password: "a brand new password" });

    expect((await change("not the password")).status).toBe(422);
    expect((await elsewhere.get("/app")).status).toBe(200);

    expect((await change(PASSWORD)).status).toBe(303);
    expect((await here.get("/app")).status).toBe(200);
    expect((await elsewhere.get("/app")).status).toBe(303);
  });
});

describe("forms from other sites", () => {
  test.each<[Record<string, string>, number]>([
    [{ "sec-fetch-site": "cross-site" }, 403],
    [{ "sec-fetch-site": "same-site" }, 403],
    [{ origin: "https://evil.example" }, 403],
    [{ origin: "null" }, 403],
    [{}, 403],
    [{ origin: "http://hop.test" }, 303],
  ])("%p answers %p", async (headers, status) => {
    const browser = await signedIn(testApp(), await newUser());
    const response = await browser.post("/app/links", { url: "example.com" }, headers);
    expect(response.status).toBe(status);
    expect(await db.$count(links)).toBe(status === 303 ? 1 : 0);
  });
});

describe("links", () => {
  async function dashboard(): Promise<Browser> {
    return signedIn(testApp(), await newUser());
  }

  test("a teammate makes, edits, archives, and deletes a link", async () => {
    const browser = await dashboard();
    const created = await browser.post("/app/links", {
      url: "example.com/launch",
      slug: "Launch",
      title: "",
      expiresOn: "",
    });
    const page = location(created) ?? "";
    expect(page).toMatch(/^\/app\/links\/[0-9a-f-]+\?notice=created$/);
    const html = await (await browser.get(page)).text();
    expect(html).toContain("http://hop.test/launch");
    expect(html).toContain("https://example.com/launch");
    expect(html).toContain("Test owner");
    expect(await (await browser.get("/app")).text()).toContain("https://example.com/launch");

    const path = page.split("?")[0] ?? "";
    const nextYear = `${new Date().getUTCFullYear() + 1}-06-30`;
    const edited = await browser.post(path, {
      url: "https://example.com/v2",
      title: "Version 2",
      expiresOn: nextYear,
    });
    expect(edited.status).toBe(303);
    expect(await db.select().from(links)).toMatchObject([
      {
        slug: "launch",
        url: "https://example.com/v2",
        title: "Version 2",
        expiresAt: new Date(`${nextYear}T23:59:59.999Z`),
      },
    ]);

    await browser.post(`${path}/archive`, { archived: "true" });
    expect(await (await browser.get("/app")).text()).not.toContain("/v2");
    expect(await (await browser.get("/app?status=archived")).text()).toContain("/v2");

    expect((await browser.post(`${path}/delete`)).status).toBe(303);
    expect((await browser.get(path)).status).toBe(404);
  });

  test("saving an edit leaves a last day that did not change as it was", async () => {
    const browser = await dashboard();
    for (const time of ["2020-01-31T10:00:00Z", "2099-01-31T10:00:00Z"]) {
      const slug = time.slice(0, 4);
      const expiresAt = new Date(time);
      const [link] = await db
        .insert(links)
        .values({ slug, url: "https://example.com/", expiresAt })
        .returning();
      const saved = await browser.post(`/app/links/${link?.id}`, {
        url: "https://example.com/",
        title: "New title",
        expiresOn: time.slice(0, 10),
      });
      expect(saved.status).toBe(303);
      expect(await db.select().from(links).where(eq(links.slug, slug))).toMatchObject([
        { title: "New title", expiresAt },
      ]);
    }
  });

  test("an address with bad values opens the page or says it is not there", async () => {
    const browser = await dashboard();
    for (const query of ["cursor=nonsense", "status=nonsense", "q=%00", "notice=constructor"]) {
      const response = await browser.get(`/app?${query}`);
      expect(response.status).toBe(200);
      expect(await response.text()).not.toContain('class="notice');
    }
    const missing = await browser.get("/app/links/nonsense");
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("Page not found");
  });

  test("a rejected form keeps what was typed and says what to fix", async () => {
    const browser = await dashboard();
    const response = await browser.post("/app/links", {
      url: "javascript:alert(1)",
      slug: "app",
      title: "Keep me",
      expiresOn: "2020-01-01",
    });
    expect(response.status).toBe(422);
    const html = await response.text();
    expect(html).toContain("Enter a full http or https URL.");
    expect(html).toContain("This slug is reserved.");
    expect(html).toContain("Pick today or a later day.");
    expect(html).toContain('value="Keep me"');
    expect(await db.$count(links)).toBe(0);
  });

  test("a taken slug and a loop are errors on the form", async () => {
    const browser = await dashboard();
    await browser.post("/app/links", { url: "example.com", slug: "one" });
    const taken = await browser.post("/app/links", { url: "example.com", slug: "one" });
    expect(taken.status).toBe(422);
    expect(await taken.text()).toContain("Another link uses this slug.");
    const loop = await browser.post("/app/links", { url: "hop.test/one" });
    expect(loop.status).toBe(422);
    expect(await loop.text()).toContain("A link cannot point back at this site.");
  });

  test("escapes what people type, and the policy blocks inline scripts", async () => {
    const browser = await dashboard();
    await browser.post("/app/links", { url: "example.com", title: "<script>alert(1)</script>" });
    const response = await browser.get("/app?q=%22%3E%3Cimg%20src=x%3E&status=nonsense");
    expect(response.headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(await response.text()).not.toContain("<img src=x>");
    expect(await (await browser.get("/app")).text()).not.toContain("<script>alert");
  });

  test("pages through more links than fit on one page", async () => {
    const browser = await dashboard();
    await db
      .insert(links)
      .values(Array.from({ length: 21 }, (_, i) => ({ slug: `n-${i}`, url: "https://x.example" })));
    const first = await (await browser.get("/app")).text();
    const older = /href="([^"]*cursor=[^"]*)"/.exec(first)?.[1]?.replaceAll("&amp;", "&") ?? "";
    expect(first.match(/class="short"/g)).toHaveLength(20);
    expect((await (await browser.get(older)).text()).match(/class="short"/g)).toHaveLength(1);
  });

  test("the QR code is an image of the short link", async () => {
    const browser = await dashboard();
    const page = location(await browser.post("/app/links", { url: "example.com" })) ?? "";
    const response = await browser.get(`${page.split("?")[0]}/qr.svg`);
    expect(response.headers.get("content-type")).toBe("image/svg+xml");
    expect(await response.text()).toStartWith("<svg");
  });
});

describe("the team", () => {
  async function invite(owner: Browser, email = "grace@example.com"): Promise<string> {
    const response = await owner.post("/app/team/invites", { email, role: "member" });
    return (
      /<code>http:\/\/hop\.test(\/invite\?token=[\w-]+)<\/code>/.exec(await response.text())?.[1] ??
      ""
    );
  }

  const accept = (browser: Browser, path: string, password = PASSWORD) =>
    browser.post("/invite", { token: path.split("=")[1] ?? "", name: "Grace", password });

  async function team(): Promise<{ app: TestApp; owner: Browser }> {
    const app = testApp();
    return { app, owner: await signedIn(app, await newUser()) };
  }

  test("an invite works once and signs the person in", async () => {
    const { app, owner } = await team();
    const path = await invite(owner);
    expect(await db.select().from(invites)).not.toMatchObject([{ tokenHash: path.split("=")[1] }]);

    const grace = new Browser(app);
    expect(await (await grace.get(path)).text()).toContain("grace@example.com");
    expect((await accept(grace, path, "short")).status).toBe(422);
    expect((await accept(grace, path)).status).toBe(303);
    expect((await grace.get("/app")).status).toBe(200);

    expect((await accept(new Browser(app), path)).status).toBe(404);
    expect(await db.$count(users)).toBe(2);
  });

  test("a rejected invite keeps the role that was picked", async () => {
    const { owner } = await team();
    const response = await owner.post("/app/team/invites", { email: "nope", role: "owner" });
    expect(response.status).toBe(422);
    expect(await response.text()).toMatch(/value="owner"[^>]*selected|selected[^>]*value="owner"/);
  });

  test("a second invite or a revoke ends the first", async () => {
    const { app, owner } = await team();
    const first = await invite(owner);
    const second = await invite(owner);
    expect((await new Browser(app).get(first)).status).toBe(404);
    expect((await new Browser(app).get(second)).status).toBe(200);
    const [row] = await db.select().from(invites);
    await owner.post(`/app/team/invites/${row?.id}/revoke`);
    expect((await new Browser(app).get(second)).status).toBe(404);
  });

  test("an invite ends after its last day", async () => {
    const { app, owner } = await team();
    const path = await invite(owner);
    await db.update(invites).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await accept(new Browser(app), path)).status).toBe(404);
  });

  test("removing a teammate signs them out and keeps their links", async () => {
    const { app, owner } = await team();
    const user = await newUser("member");
    const member = await signedIn(app, user);
    await member.post("/app/links", { url: "example.com", slug: "kept" });
    expect((await owner.post(`/app/team/${user.id}/remove`)).status).toBe(303);
    expect((await member.get("/app")).status).toBe(303);
    expect(await db.select().from(links)).toMatchObject([{ slug: "kept", createdByUserId: null }]);
  });

  test("members cannot manage the team, and owners cannot remove themselves", async () => {
    const { app } = await team();
    const member = await signedIn(app, await newUser("member"));
    const second = await newUser("owner", "second@example.com");
    const secondOwner = await signedIn(app, second);
    for (const path of [
      "/app/team/invites",
      `/app/team/invites/${second.id}/revoke`,
      `/app/team/${second.id}/remove`,
    ]) {
      expect((await member.post(path, { email: "x@example.com", role: "owner" })).status).toBe(403);
    }
    await secondOwner.post(`/app/team/${second.id}/remove`);
    expect(await db.$count(users)).toBe(3);
    expect(await db.$count(invites)).toBe(0);
  });
});

test("pages link assets that exist and can be cached forever", async () => {
  const { request } = testApp();
  const html = await (await request("/login")).text();
  const assets = [...html.matchAll(/(?:href|src)="(\/assets\/[^"]+)"/g)].map(
    (match) => match[1] ?? "",
  );
  expect(assets).toHaveLength(3);
  for (const path of assets) {
    const response = await request(path);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("immutable");
  }
  expect((await request("/assets/app.css")).status).toBe(404);
  expect(assets).toContain(location(await request("/favicon.ico")) ?? "");
});
