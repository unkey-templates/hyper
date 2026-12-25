import { type AppContext, Hyper, HyperError } from "@hyper/core";
import { renderSVG } from "uqr";
import { z } from "zod";
import {
  acceptInvite,
  createInvite,
  findInvite,
  listInvites,
  revokeInvite,
} from "../auth/invites.ts";
import { sameOrigin, sessionCookie, signedInUserId, signIn, signOut } from "../auth/sessions.ts";
import {
  authenticate,
  changePassword,
  emailInUse,
  findUser,
  hasUsers,
  listUsers,
  removeUser,
  type User,
} from "../auth/users.ts";
import type { Config } from "../config.ts";
import { DEMO_HOME } from "../demo/sample.ts";
import { type Db, isUniqueViolation } from "../db/client.ts";
import type { ClickRecorder } from "../links/clicks.ts";
import {
  createLink,
  creatorName,
  deleteLink,
  findLink,
  findLinkBySlug,
  isCursor,
  type Link,
  listLinks,
  SlugTakenError,
  updateLink,
} from "../links/links.ts";
import { LINK_STATUSES } from "../links/constants.ts";
import { idParams, searchSchema } from "../links/schemas.ts";
import { slugSchema } from "../links/slug.ts";
import { dailyClicks, linkStats, overview } from "../links/stats.ts";
import type { Origins } from "../origin.ts";
import {
  acceptInviteForm,
  changePasswordForm,
  createLinkForm,
  EMPTY_FORM,
  editLinkForm,
  type FormState,
  inviteForm,
  loginForm,
  parseForm,
  rejectForm,
} from "./forms.ts";
import { render, seeOther } from "./html.ts";
import { AppPage } from "./layout.tsx";
import { LinkPage, STAT_WINDOWS } from "./pages/link.tsx";
import { LinksPage, OVERVIEW_DAYS } from "./pages/links.tsx";
import { AcceptInvitePage, LoginPage, MessagePage } from "./pages/signed-out.tsx";
import { AccountPage, TeamPage } from "./pages/team.tsx";

interface Services {
  readonly db: Db;
  readonly config: Config;
  readonly origins: Origins;
  readonly clicks: ClickRecorder;
}

const PAGE_SIZE = 20;

/** Messages a redirect can ask the next page to show. */
const NOTICES = new Map([
  ["saved", "Changes saved."],
  ["archived", "Link archived. It no longer redirects."],
  ["restored", "Link restored."],
  ["deleted", "Link deleted."],
  ["password", "Password changed."],
  ["created", "Link created. Copy it and share it."],
]);

const noticeSchema = z.object({
  notice: z
    .string()
    .transform((key) => NOTICES.get(key))
    .optional(),
});

// A stale bookmark should open the page, not fail, so bad values fall back.
const linksQuery = noticeSchema.extend({
  status: z.enum(LINK_STATUSES).catch("active"),
  q: searchSchema.optional().catch(undefined),
  cursor: z.string().refine(isCursor).optional().catch(undefined),
});

const linkQuery = noticeSchema.extend({
  days: z.coerce.number().pipe(z.literal(STAT_WINDOWS)).catch(30),
});

const page = { meta: { internal: true } } as const;

const pageNotFound = () =>
  new HyperError({ status: 404, code: "not_found", message: "Page not found." });

const linkGone = () =>
  new HyperError({
    status: 404,
    code: "link_not_found",
    message: "Link not found.",
    fix: "Someone on your team may have deleted it.",
  });

/** Only paths inside the dashboard, so a crafted sign-in link cannot send people elsewhere. */
function safeNext(next: unknown): string {
  return typeof next === "string" && /^\/app(?:[/?]|$)/.test(next) ? next : "/app";
}

/** Runs a change that can fail for a reason the person can fix, and returns the form with it. */
async function orFormError<T>(
  body: unknown,
  change: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false; form: FormState }> {
  try {
    return { ok: true, value: await change() };
  } catch (error) {
    if (error instanceof SlugTakenError) {
      return { ok: false, form: rejectForm(body, { slug: "Another link uses this slug." }) };
    }
    if (error instanceof HyperError && error.code === "redirect_loop") {
      return {
        ok: false,
        form: rejectForm(body, { url: "A link cannot point back at this site." }),
      };
    }
    throw error;
  }
}

/** Sign-in, sign-out, and joining a team. */
function accountRoutes({ db }: Services) {
  const invalidInvite = () =>
    render(
      <MessagePage
        title="Invite not valid"
        detail="This invite was used, revoked, or is older than 7 days. Ask your team for a new one."
        action={{ href: "/login", label: "Sign in" }}
      />,
      404,
    );

  return new Hyper()
    .get(
      "/login",
      { ...page, query: z.object({ next: z.string().optional() }) },
      async ({ ctx, query }) => {
        const next = safeNext(query.next);
        if (signedInUserId(ctx)) return seeOther(next);
        return render(<LoginPage form={EMPTY_FORM} next={next} fresh={!(await hasUsers(db))} />);
      },
    )
    .post("/login", page, async ({ ctx, body }) => {
      const next = safeNext((body as { next?: unknown } | null)?.next);
      const parsed = parseForm(loginForm, body);
      if (!parsed.ok)
        return render(<LoginPage form={parsed.form} next={next} fresh={false} />, 422);
      const user = await authenticate(db, parsed.data.email, parsed.data.password);
      if (!user) {
        const form = rejectForm(body, { form: "That email and password do not match." });
        return render(<LoginPage form={form} next={next} fresh={false} />, 401);
      }
      signIn(ctx, user.id);
      return seeOther(next);
    })
    .post("/logout", page, ({ ctx }) => {
      signOut(ctx);
      return seeOther("/login");
    })
    .get(
      "/invite",
      { ...page, query: z.object({ token: z.string().catch("") }) },
      async ({ query }) => {
        const invite = await findInvite(db, query.token);
        if (!invite) return invalidInvite();
        return render(<AcceptInvitePage invite={invite} token={query.token} form={EMPTY_FORM} />);
      },
    )
    .post("/invite", page, async ({ ctx, body }) => {
      const token = z.object({ token: z.string() }).safeParse(body).data?.token ?? "";
      const invite = await findInvite(db, token);
      if (!invite) return invalidInvite();
      const parsed = parseForm(acceptInviteForm, body);
      if (!parsed.ok) {
        return render(<AcceptInvitePage invite={invite} token={token} form={parsed.form} />, 422);
      }
      const user = await acceptInvite(db, token, parsed.data).catch((error: unknown) => {
        // The person got an account another way after the invite was made.
        if (isUniqueViolation(error)) return undefined;
        throw error;
      });
      if (!user) return invalidInvite();
      signIn(ctx, user.id);
      return seeOther("/app");
    });
}

interface SignedIn extends AppContext {
  readonly user: User;
}

function requireOwner(user: User): User {
  if (user.role === "owner") return user;
  throw new HyperError({
    status: 403,
    code: "owners_only",
    message: "Only owners can do that.",
    fix: "Ask an owner of this team.",
  });
}

/** The dashboard. Every route here needs a signed-in user. */
function dashboardRoutes({ db, origins }: Services) {
  type LinksQuery = z.infer<typeof linksQuery>;

  async function linksPage(
    req: Request,
    user: User,
    query: LinksQuery,
    form: FormState,
    status = 200,
  ) {
    const { notice, ...filter } = query;
    const [list, totals] = await Promise.all([
      listLinks(db, { ...filter, limit: PAGE_SIZE }),
      overview(db, OVERVIEW_DAYS),
    ]);
    const ids = list.links.map((link) => link.id);
    const trends = await dailyClicks(db, ids, OVERVIEW_DAYS);
    return render(
      <AppPage title="Links" user={user} section="links">
        <LinksPage
          home="/app"
          origin={origins.of(req)}
          form={form}
          totals={totals}
          links={list.links}
          trends={trends}
          filter={filter}
          nextCursor={list.nextCursor}
          notice={notice}
        />
      </AppPage>,
      status,
    );
  }

  async function linkPage(
    req: Request,
    user: User,
    link: Link,
    { days, notice }: z.infer<typeof linkQuery>,
    form: FormState,
    status = 200,
  ) {
    const [stats, creator] = await Promise.all([
      linkStats(db, link.id, days),
      creatorName(db, link.createdBy),
    ]);
    const origin = origins.of(req);
    const qr = `/app/links/${link.id}/qr.svg`;
    return render(
      <AppPage title={link.title ?? link.slug} user={user} section="links">
        <LinkPage home="/app" {...{ origin, link, creator, stats, qr, form, notice }} />
      </AppPage>,
      status,
    );
  }

  async function teamPage(
    user: User,
    form: FormState,
    { inviteUrl, status = 200 }: { inviteUrl?: string; status?: number } = {},
  ) {
    const [members, invites] = await Promise.all([
      listUsers(db),
      user.role === "owner" ? listInvites(db) : [],
    ]);
    return render(<TeamPage {...{ user, members, invites, form, inviteUrl }} />, status);
  }

  const team = new Hyper<SignedIn>({ prefix: "/app/team" })
    .derive(({ ctx }) => ({ owner: requireOwner(ctx.user) }))
    .post("/invites", page, async ({ ctx, req, body }) => {
      const parsed = parseForm(inviteForm, body);
      if (!parsed.ok) return teamPage(ctx.owner, parsed.form, { status: 422 });
      if (await emailInUse(db, parsed.data.email)) {
        const form = rejectForm(body, { email: "This person already has an account." });
        return teamPage(ctx.owner, form, { status: 422 });
      }
      const token = await createInvite(db, { ...parsed.data, invitedBy: ctx.owner.id });
      const inviteUrl = `${origins.of(req)}/invite?token=${token}`;
      return teamPage(ctx.owner, EMPTY_FORM, { inviteUrl });
    })
    .post("/invites/:id/revoke", { ...page, params: idParams }, async ({ params }) => {
      await revokeInvite(db, params.id);
      return seeOther("/app/team");
    })
    .post("/:id/remove", { ...page, params: idParams }, async ({ ctx, params }) => {
      // An owner who could remove themselves could leave the team with no owner.
      if (params.id !== ctx.owner.id) await removeUser(db, params.id);
      return seeOther("/app/team");
    });

  return new Hyper()
    .derive(async ({ ctx }) => {
      const id = signedInUserId(ctx);
      const user = id && (await findUser(db, id));
      if (!user)
        throw new HyperError({ status: 401, code: "signed_out", message: "Sign in first." });
      return { user };
    })
    .get("/app", { ...page, query: linksQuery }, ({ ctx, req, query }) =>
      linksPage(req, ctx.user, query, EMPTY_FORM),
    )
    .post("/app/links", page, async ({ ctx, req, body }) => {
      const reject = (form: FormState) => linksPage(req, ctx.user, { status: "active" }, form, 422);
      const parsed = parseForm(createLinkForm, body);
      if (!parsed.ok) return reject(parsed.form);
      const { expiresOn, ...fields } = parsed.data;
      const result = await orFormError(body, async () => {
        origins.rejectLoop(req, fields.url);
        return createLink(
          db,
          { ...fields, expiresAt: expiresOn },
          { type: "user", id: ctx.user.id },
        );
      });
      return result.ok
        ? seeOther(`/app/links/${result.value.id}?notice=created`)
        : reject(result.form);
    })
    .get(
      "/app/links/:id",
      { ...page, params: idParams, query: linkQuery },
      async ({ ctx, req, params, query }) => {
        const link = await findLink(db, params.id);
        if (!link) throw linkGone();
        return linkPage(req, ctx.user, link, query, EMPTY_FORM);
      },
    )
    .post("/app/links/:id", { ...page, params: idParams }, async ({ ctx, req, params, body }) => {
      const link = await findLink(db, params.id);
      if (!link) throw linkGone();
      const reject = (form: FormState) => linkPage(req, ctx.user, link, { days: 30 }, form, 422);
      const parsed = parseForm(editLinkForm(link.expiresAt), body);
      if (!parsed.ok) return reject(parsed.form);
      const { url, title, expiresOn } = parsed.data;
      const result = await orFormError(body, async () => {
        origins.rejectLoop(req, url);
        return updateLink(db, link.id, {
          url,
          title: title ?? null,
          expiresAt: expiresOn ?? null,
        });
      });
      return result.ok ? seeOther(`/app/links/${link.id}?notice=saved`) : reject(result.form);
    })
    .post(
      "/app/links/:id/archive",
      { ...page, params: idParams, body: z.object({ archived: z.stringbool() }) },
      async ({ params, body }) => {
        if (!(await updateLink(db, params.id, body))) throw linkGone();
        const notice = body.archived ? "archived" : "restored";
        return seeOther(`/app/links/${params.id}?notice=${notice}`);
      },
    )
    .post("/app/links/:id/delete", { ...page, params: idParams }, async ({ params }) => {
      await deleteLink(db, params.id);
      return seeOther("/app?notice=deleted");
    })
    .get("/app/links/:id/qr.svg", { ...page, params: idParams }, async ({ req, params }) => {
      const link = await findLink(db, params.id);
      if (!link) throw linkGone();
      return qrCode(`${origins.of(req)}/${link.slug}`);
    })
    .get("/app/team", page, ({ ctx }) => teamPage(ctx.user, EMPTY_FORM))
    .get("/app/account", { ...page, query: noticeSchema }, ({ ctx, query }) =>
      render(<AccountPage user={ctx.user} form={EMPTY_FORM} notice={query.notice} />),
    )
    .post("/app/account", page, async ({ ctx, body }) => {
      const reject = (form: FormState) => render(<AccountPage user={ctx.user} form={form} />, 422);
      const parsed = parseForm(changePasswordForm, body);
      if (!parsed.ok) return reject(parsed.form);
      const { currentPassword, password } = parsed.data;
      if (!(await authenticate(db, ctx.user.email, currentPassword))) {
        return reject(rejectForm(body, { currentPassword: "That is not your current password." }));
      }
      await changePassword(db, ctx.user.id, password);
      signIn(ctx, ctx.user.id);
      return seeOther("/app/account?notice=password");
    })
    .use(team);
}

function qrCode(text: string): Response {
  // Scanners need a white border of four modules.
  return new Response(renderSVG(text, { border: 4, ecc: "M" }), {
    headers: { "content-type": "image/svg+xml", "cache-control": "private, no-cache" },
  });
}

/** The short links themselves. Public. */
export function redirectRoutes({ db, clicks, origins }: Services) {
  return new Hyper().get("/:slug", page, async ({ params, req }) => {
    const slug = slugSchema.safeParse(params.slug.toLowerCase());
    const link = slug.success && (await findLinkBySlug(db, slug.data));
    if (!link) throw pageNotFound();
    // The app can answer on hosts it does not know when a link is made, so check for a loop here too.
    if (link.status !== "active" || origins.isLoop(req, link.url)) {
      return render(
        <MessagePage
          title="This link has ended"
          detail="The person who shared it can send you a new one."
        />,
        410,
      );
    }
    clicks.record(link.id, req);
    // Not cached, so an edit or archive takes effect on the next click and every click counts.
    return new Response(null, {
      status: 302,
      headers: { location: link.url, "cache-control": "no-store" },
    });
  });
}

/** Everything that uses the session cookie. */
export function webRoutes(services: Services) {
  return (
    new Hyper()
      .use(sameOrigin)
      .use(sessionCookie(services.db, services.config))
      // Visitors see what Hop does before they are asked to sign in.
      .get("/", page, ({ ctx }) => seeOther(signedInUserId(ctx) ? "/app" : DEMO_HOME))
      .use("", accountRoutes(services))
      .use("", dashboardRoutes(services))
  );
}

/** What a browser gets for an error. */
export function errorPage(error: HyperError, req: Request): Response {
  if (error.code === "signed_out") {
    const { pathname, search } = new URL(req.url);
    const next = req.method === "GET" ? `?next=${encodeURIComponent(pathname + search)}` : "";
    return seeOther(`/login${next}`);
  }
  // Pages validate only what is in the address. Forms report their own errors.
  const badAddress = error.code === "validation_failed";
  if (badAddress || (error.status === 404 && error.code !== "link_not_found")) {
    return render(
      <MessagePage
        title="Page not found"
        detail="Check the address, or ask whoever sent the link."
      />,
      404,
    );
  }
  const detail =
    error.status >= 500
      ? "Something went wrong on our side. Try again in a minute."
      : [error.why, error.fix].filter(Boolean).join(" ");
  return render(
    <MessagePage
      title={error.status >= 500 ? "Something went wrong" : error.message}
      detail={detail}
      action={{ href: "/app", label: "Go to your links" }}
    />,
    error.status,
  );
}
