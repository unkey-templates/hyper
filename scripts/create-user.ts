import { parseArgs } from "node:util";
import { z } from "zod";
import { passwordSchema } from "../src/auth/passwords.ts";
import { createUser, emailSchema, nameSchema, roleSchema } from "../src/auth/users.ts";
import { isUniqueViolation, openDatabase } from "../src/db/client.ts";

const USAGE = `Usage: bun run user:create --email you@example.com --name "Your Name" [--role owner|member]

Prompts for a password. In scripts, set it in USER_PASSWORD instead.`;

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "owner" },
    help: { type: "boolean", short: "h" },
  },
});

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Reads a line without showing it. */
function promptHidden(question: string): string {
  const echo = (flag: "echo" | "-echo") =>
    process.stdin.isTTY && Bun.spawnSync(["stty", flag], { stdin: "inherit" });
  echo("-echo");
  try {
    return prompt(question) ?? "";
  } finally {
    echo("echo");
    console.log();
  }
}

if (values.help) {
  console.log(USAGE);
  process.exit(0);
}

const input = z
  .object({ email: emailSchema, name: nameSchema, role: roleSchema, password: passwordSchema })
  .safeParse({
    ...values,
    password: Bun.env.USER_PASSWORD ?? promptHidden("Password (at least 12 characters):"),
  });
if (!input.success) fail(`${z.prettifyError(input.error)}\n\n${USAGE}`);

const url = Bun.env.DATABASE_URL || fail("Set DATABASE_URL.");
const { db, close } = openDatabase(url, { max: 1 });
try {
  const user = await createUser(db, input.data);
  console.log(`Created ${user.role} ${user.email}.`);
} catch (error) {
  if (!isUniqueViolation(error)) throw error;
  fail(`${input.data.email} already has an account.`);
} finally {
  await close();
}
