import { z } from "zod";

// The OWASP minimum for argon2id. Bun's default needs 64 MiB for every sign-in.
const ARGON2 = { algorithm: "argon2id", memoryCost: 19_456, timeCost: 2 } as const;

export const passwordSchema = z
  .string()
  .min(12, "Use at least 12 characters.")
  .max(128, "Use at most 128 characters.");

export const hashPassword = (password: string): Promise<string> =>
  Bun.password.hash(password, ARGON2);

const decoy = hashPassword(crypto.randomUUID());

/** Takes the same time whether or not the account exists, so sign-in does not reveal who has one. */
export async function verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
  const matched = await Bun.password.verify(password, hash ?? (await decoy));
  return matched && hash !== undefined;
}
