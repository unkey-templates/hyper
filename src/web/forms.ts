import { z } from "zod";
import { emailSchema, nameSchema, roleSchema } from "../auth/users.ts";
import { passwordSchema } from "../auth/passwords.ts";
import { destinationSchema, titleSchema } from "../links/schemas.ts";
import { slugSchema } from "../links/slug.ts";
import { isoDay } from "./format.ts";

/** What a form shows after a failed post: what was typed, and one message per field. */
export interface FormState {
  readonly values: Readonly<Record<string, string>>;
  readonly errors: Readonly<Record<string, string>>;
}

export const EMPTY_FORM: FormState = { values: {}, errors: {} };

const SECRET_FIELDS = new Set(["password", "currentPassword"]);

/** Keeps the text fields of a posted form, without passwords. */
function typedValues(body: unknown): Record<string, string> {
  if (typeof body !== "object" || body === null) return {};
  return Object.fromEntries(
    Object.entries(body).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === "string" && !SECRET_FIELDS.has(entry[0]),
    ),
  );
}

export function rejectForm(body: unknown, errors: Record<string, string>): FormState {
  return { values: typedValues(body), errors };
}

type Parsed<T> =
  { readonly ok: true; readonly data: T } | { readonly ok: false; readonly form: FormState };

export function parseForm<S extends z.ZodType>(schema: S, body: unknown): Parsed<z.output<S>> {
  const result = schema.safeParse(body);
  if (result.success) return { ok: true, data: result.data };
  const errors: Record<string, string> = {};
  for (const { path, message } of result.error.issues)
    errors[String(path[0] ?? "form")] ??= message;
  return { ok: false, form: rejectForm(body, errors) };
}

/** Browsers send an empty string for an empty field. */
const optional = <S extends z.ZodType<unknown, string>>(schema: S) =>
  z
    .string()
    .trim()
    .transform((value) => value || undefined)
    .pipe(schema.optional())
    .optional();

/** Accepts `example.com/page` and reads it as HTTPS. */
const typedUrl = z
  .string({ error: "Enter a URL." })
  .trim()
  .min(1, "Enter a URL.")
  .transform((value) => (value.includes("://") ? value : `https://${value}`))
  .pipe(destinationSchema);

/**
 * A day from a date field. The link works until that day ends in UTC. The field cannot show a time,
 * so an unchanged day keeps the `current` one, also when it has passed.
 */
const lastDay = (current: Date | null) =>
  z.iso
    .date("Enter a date.")
    .transform((day) =>
      current && day === isoDay(current) ? current : new Date(`${day}T23:59:59.999Z`),
    )
    .refine((end) => end === current || end.getTime() > Date.now(), "Pick today or a later day.");

export const editLinkForm = (expiresAt: Date | null) =>
  z.object({
    url: typedUrl,
    title: optional(titleSchema),
    expiresOn: optional(lastDay(expiresAt)),
  });

export const createLinkForm = editLinkForm(null).extend({
  slug: optional(z.string().toLowerCase().pipe(slugSchema)),
});

export const loginForm = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(128, "Use at most 128 characters."),
});

export const acceptInviteForm = z.object({
  token: z.string(),
  name: nameSchema,
  password: passwordSchema,
});

export const inviteForm = z.object({ email: emailSchema, role: roleSchema });

export const changePasswordForm = z.object({
  currentPassword: z.string().min(1, "Enter your current password.").max(128),
  password: passwordSchema,
});
