import { DEFAULT_SCALAR_CDN_URL, scalarHtml } from "@hyper/openapi";

/** The interactive API reference. It has its own policy because Scalar loads from a CDN. */
export function docsPage(): Response {
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const cdn = new URL(DEFAULT_SCALAR_CDN_URL).origin;
  const html = scalarHtml({
    title: "Hop API",
    nonce,
    scalar: {
      telemetry: false,
      showDeveloperTools: "never",
      agent: { disabled: true },
    },
  });
  return new Response(html, {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "content-security-policy": [
        "default-src 'none'",
        `script-src 'nonce-${nonce}' ${cdn}`,
        `style-src 'unsafe-inline' ${cdn}`,
        "font-src https://fonts.scalar.com data:",
        "img-src 'self' data:",
        "connect-src 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
      ].join("; "),
    },
  });
}
