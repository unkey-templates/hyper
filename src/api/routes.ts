import { created, Hyper, HyperError, noContent, ok } from "@hyper/core";
import type { z } from "zod";
import type { Db } from "../db/client.ts";
import {
  createLink,
  deleteLink,
  findLink,
  type Link,
  type LinkPatch,
  listLinks,
  updateLink,
} from "../links/links.ts";
import {
  createLinkSchema,
  idParams,
  linkPageSchema,
  linkSchema,
  linkStatsSchema,
  listLinksSchema,
  statsQuerySchema,
  updateLinkSchema,
} from "../links/schemas.ts";
import { linkStats } from "../links/stats.ts";
import type { Origins } from "../origin.ts";
import { requirePrincipal } from "./principal.ts";

type LinkBody = z.infer<typeof linkSchema>;

function linkBody(link: Link, origin: string): LinkBody {
  return {
    id: link.id,
    slug: link.slug,
    shortUrl: `${origin}/${link.slug}`,
    url: link.url,
    title: link.title,
    status: link.status,
    createdBy: link.createdBy,
    expiresAt: link.expiresAt?.toISOString() ?? null,
    archivedAt: link.archivedAt?.toISOString() ?? null,
    createdAt: link.createdAt.toISOString(),
    updatedAt: link.updatedAt.toISOString(),
  };
}

const linkNotFound = () =>
  new HyperError({
    status: 404,
    code: "link_not_found",
    message: "Link not found.",
    fix: "Check the id, or list links with `GET /v1/links`.",
  });

function toPatch({ expiresAt, ...patch }: z.infer<typeof updateLinkSchema>): LinkPatch {
  return expiresAt === undefined
    ? patch
    : { ...patch, expiresAt: expiresAt === null ? null : new Date(expiresAt) };
}

/** The `/v1` API. Unkey checks keys and rate limits before a request gets here. */
export function apiRoutes({ db, origins }: { db: Db; origins: Origins }) {
  const tags = ["Links"];
  return new Hyper({ prefix: "/v1" })
    .derive(({ ctx, req }) => {
      const principal = requirePrincipal(req);
      ctx.log?.set({ unkey_key_id: principal.keyId });
      return { principal };
    })
    .get(
      "/links",
      {
        query: listLinksSchema,
        responses: { 200: linkPageSchema },
        meta: { name: "listLinks", summary: "List links", description: "Newest first.", tags },
      },
      async ({ query, req }) => {
        const page = await listLinks(db, query);
        const origin = origins.of(req);
        return ok({
          data: page.links.map((link) => linkBody(link, origin)),
          nextCursor: page.nextCursor,
        });
      },
    )
    .post(
      "/links",
      {
        body: createLinkSchema,
        responses: { 201: linkSchema },
        meta: { name: "createLink", summary: "Create a link", tags },
      },
      async ({ body, req, ctx }) => {
        origins.rejectLoop(req, body.url);
        const { expiresAt, ...fields } = body;
        const link = await createLink(
          db,
          { ...fields, expiresAt: expiresAt === undefined ? undefined : new Date(expiresAt) },
          { type: "api", id: ctx.principal.subject },
        );
        return created(linkBody(link, origins.of(req)), {
          headers: { location: `/v1/links/${link.id}` },
        });
      },
    )
    .get(
      "/links/:id",
      {
        params: idParams,
        responses: { 200: linkSchema },
        meta: { name: "getLink", summary: "Get a link", tags },
      },
      async ({ params, req }) => {
        const link = await findLink(db, params.id);
        if (!link) throw linkNotFound();
        return ok(linkBody(link, origins.of(req)));
      },
    )
    .patch(
      "/links/:id",
      {
        params: idParams,
        body: updateLinkSchema,
        responses: { 200: linkSchema },
        meta: {
          name: "updateLink",
          summary: "Update a link",
          description: "The slug is permanent, so links people already shared keep working.",
          tags,
        },
      },
      async ({ params, body, req }) => {
        if (body.url) origins.rejectLoop(req, body.url);
        const link = await updateLink(db, params.id, toPatch(body));
        if (!link) throw linkNotFound();
        return ok(linkBody(link, origins.of(req)));
      },
    )
    .delete(
      "/links/:id",
      {
        params: idParams,
        meta: {
          name: "deleteLink",
          summary: "Delete a link",
          description: "Deletes the link and its clicks. The slug becomes free again.",
          tags,
        },
      },
      async ({ params }) => {
        if (!(await deleteLink(db, params.id))) throw linkNotFound();
        return noContent();
      },
    )
    .get(
      "/links/:id/stats",
      {
        params: idParams,
        query: statsQuerySchema,
        responses: { 200: linkStatsSchema },
        meta: {
          name: "getLinkStats",
          summary: "Get click stats",
          description: "Counts whole UTC days, including today. Bots are not counted.",
          tags,
        },
      },
      async ({ params, query }) => {
        if (!(await findLink(db, params.id))) throw linkNotFound();
        return ok(await linkStats(db, params.id, query.days));
      },
    );
}
