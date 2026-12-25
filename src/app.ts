import { type ErrorFormatter, Hyper, type Middleware, problemJson } from "@hyper/core";
import { health } from "@hyper/health";
import { log, type LogBuilder, type LogDrain } from "@hyper/log";
import { DrizzleQueryError, sql } from "drizzle-orm";
import { describeApi } from "./api/openapi.ts";
import { apiRoutes } from "./api/routes.ts";
import type { Config } from "./config.ts";
import type { Db } from "./db/client.ts";
import { demoRoutes } from "./demo/routes.tsx";
import { clickRecorder } from "./links/clicks.ts";
import { publicOrigins } from "./origin.ts";
import { assetRoutes } from "./web/assets.ts";
import { docsPage } from "./web/docs.ts";
import { errorPage, redirectRoutes, webRoutes } from "./web/routes.tsx";

declare module "@hyper/core" {
  interface AppContext {
    readonly log?: LogBuilder;
  }
}

export interface AppOptions {
  readonly config: Config;
  readonly db: Db;
  /** Where request logs go. Standard output by default. */
  readonly logDrains?: readonly LogDrain[];
  /** Runs last during shutdown, when nothing uses the database any more. */
  readonly closeDatabase?: () => Promise<void>;
}

const problem = problemJson();

/** Problem details for the API, pages for browsers. */
const formatError: ErrorFormatter = (error, req) => {
  if (req && !/^\/v1(?:\/|$)/.test(new URL(req.url).pathname)) return errorPage(error, req);
  const response = problem(error, req);
  response.headers.set("cache-control", "no-store");
  return response;
};

const noStore: Middleware = async ({ next }) => {
  const response = (await next()) as Response;
  response.headers.set("cache-control", "no-store");
  return response;
};

/** Adds what you need to find a request in the Unkey dashboard. */
const deploymentFields =
  (config: Config): Middleware =>
  ({ ctx, req, next }) => {
    ctx.log?.set({
      unkey_request_id: req.headers.get("x-unkey-request-id") ?? undefined,
      region: config.UNKEY_REGION,
      deployment: config.UNKEY_DEPLOYMENT_ID,
    });
    return next();
  };

/** Drizzle puts query parameters in its error message, and those can be emails or password hashes. */
const hideQueryParameters: Middleware = async ({ next }) => {
  try {
    return await next();
  } catch (error) {
    if (!(error instanceof DrizzleQueryError)) throw error;
    const reason = error.cause?.message ?? "Unknown reason";
    throw new Error(`${reason} in query: ${error.query}`, { cause: error });
  }
};

export function createApp({ config, db, logDrains, closeDatabase }: AppOptions) {
  const origins = publicOrigins(config.PUBLIC_URL);
  const clicks = clickRecorder(db);
  const services = { db, config, origins, clicks };
  const api = apiRoutes(services);
  const openapi = describeApi(api.build());

  return new Hyper({ name: "hop", formatError, security: { bodyLimitBytes: 64 * 1024 } })
    .plugin({
      name: "database",
      async dispose() {
        await clicks.flush();
        await closeDatabase?.();
      },
    })
    .use(
      health({
        livenessPath: false,
        readinessPath: false,
        timeoutMs: 2_000,
        // Restarting this process does not fix the database, so a database outage is reported and
        // the check still passes.
        checks: {
          database: {
            required: false,
            check: async () => {
              await db.execute(sql`select 1`);
            },
          },
        },
      }),
    )
    .use(log({ service: "hop", level: config.LOG_LEVEL, ...(logDrains && { drains: logDrains }) }))
    .use(deploymentFields(config))
    .use(hideQueryParameters)
    .get("/openapi.json", { meta: { internal: true } }, () => Response.json(openapi))
    .get("/docs", { meta: { internal: true } }, docsPage)
    .use("", assetRoutes())
    .use("", new Hyper().use(noStore).use("", api))
    .use("", demoRoutes())
    .use("", webRoutes(services))
    .use("", redirectRoutes(services));
}
