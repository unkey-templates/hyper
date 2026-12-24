import { redirect } from "@hyper/core";
import type { VNode } from "preact";
import { renderToString } from "preact-render-to-string";

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "form-action 'self'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
].join("; ");

/** Sends a page. Preact escapes every value, and the policy blocks inline scripts and styles. */
export function render(page: VNode, status = 200): Response {
  return new Response(`<!doctype html>${renderToString(page)}`, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": CSP,
      "cache-control": "no-store",
    },
  });
}

/** Sends the browser to `path` with GET after a form post. */
export const seeOther = (path: string): Response => redirect(path, 303);
