import { z } from "zod";

/** Text that Postgres can store. It rejects the NUL character with an error. */
export const storableText = z
  .string()
  .refine((text) => !text.includes("\0"), "Remove the NUL character.");
