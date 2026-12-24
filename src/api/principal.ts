import { HyperError } from "@hyper/core";
import { z } from "zod";

/**
 * The Unkey gateway checks the API key and forwards who called in this header. It removes any copy
 * a client sends. The app never sees or stores the key.
 * https://www.unkey.com/docs/compute/gateway/principal
 */
export const PRINCIPAL_HEADER = "x-unkey-principal";

const principalSchema = z.object({
  subject: z.string().min(1),
  type: z.literal("API_KEY"),
  source: z.object({
    key: z.object({ keyId: z.string(), permissions: z.array(z.string()).default([]) }),
  }),
});

const headerSchema = z
  .string()
  .transform((header, ctx) => {
    try {
      return JSON.parse(header) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Not JSON." });
      return z.NEVER;
    }
  })
  .pipe(principalSchema);

export type Permission = "links.read" | "links.write";

export interface Principal {
  /** The external id of the key's identity, or the key id when it has no identity. */
  readonly subject: string;
  readonly keyId: string;
}

const permissionFor = (method: string): Permission =>
  method === "GET" || method === "HEAD" ? "links.read" : "links.write";

/** Returns the caller. Throws 401 without a principal and 403 without the permission. */
export function requirePrincipal(req: Request): Principal {
  const parsed = headerSchema.safeParse(req.headers.get(PRINCIPAL_HEADER));
  if (!parsed.success) {
    throw new HyperError({
      status: 401,
      code: "missing_principal",
      message: "API key required.",
      why: "The request did not come through an Unkey gateway with a Key Auth policy.",
      fix: "Call the public URL with `Authorization: Bearer <key>`.",
    });
  }
  const { subject, source } = parsed.data;
  const needed = permissionFor(req.method);
  if (!source.key.permissions.includes(needed)) {
    throw new HyperError({
      status: 403,
      code: "missing_permission",
      message: "Permission missing.",
      why: `This request needs the \`${needed}\` permission.`,
      fix: "Add the permission to the key in Unkey.",
    });
  }
  return { subject, keyId: source.key.keyId };
}
