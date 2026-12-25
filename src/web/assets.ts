import { Hyper, HyperError, redirect } from "@hyper/core";
import script from "../client/app.client.js" with { type: "text" };
import css from "../client/app.css" with { type: "text" };
import { bundleDemo } from "../demo/bundle.ts" with { type: "macro" };
import icon from "../client/favicon.svg" with { type: "text" };

// The macro runs while Bun compiles this file, so the build holds the finished script.
const demo = bundleDemo();

// The files are part of the bundle, so the build is one file and serving them reads no disk.
const sources = {
  "app.css": { body: css, type: "text/css; charset=utf-8" },
  "app.js": { body: script, type: "text/javascript; charset=utf-8" },
  "demo.js": { body: demo, type: "text/javascript; charset=utf-8" },
  "favicon.svg": { body: icon, type: "image/svg+xml" },
} as const;

type AssetName = keyof typeof sources;

const hashed = (name: AssetName): string =>
  name.replace(".", `.${Bun.hash(sources[name].body).toString(36)}.`);

const files = new Map(
  Object.entries(sources).map(([name, { body, type }]) => [
    hashed(name as AssetName),
    { type, plain: body, gzip: Bun.gzipSync(body) },
  ]),
);

/** The URL of a file in `src/client`. It changes with the content, so browsers cache it forever. */
export const asset = (name: AssetName): string => `/assets/${hashed(name)}`;

export function assetRoutes() {
  return (
    new Hyper()
      // Browsers ask for this on pages that name no icon, such as the API docs.
      .get("/favicon.ico", { meta: { internal: true } }, () => redirect(asset("favicon.svg")))
      .get("/assets/:file", { meta: { internal: true } }, ({ params, req }) => {
        const file = files.get(params.file);
        if (!file)
          throw new HyperError({ status: 404, code: "not_found", message: "Page not found." });
        const gzip = req.headers.get("accept-encoding")?.includes("gzip") ?? false;
        return new Response(gzip ? file.gzip : file.plain, {
          headers: {
            "content-type": file.type,
            "cache-control": "public, max-age=31536000, immutable",
            vary: "accept-encoding",
            ...(gzip && { "content-encoding": "gzip" }),
          },
        });
      })
  );
}
