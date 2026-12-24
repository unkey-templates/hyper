import { SQL } from "bun";
import { drizzle } from "drizzle-orm/bun-sql";
import { migrate } from "drizzle-orm/bun-sql/migrator";

/** Applies every pending migration in `drizzle/`. Needs a direct connection that can run DDL. */
export async function migrateDatabase(url: string): Promise<void> {
  const client = new SQL(url, { max: 1 });
  try {
    await migrate(drizzle({ client }), { migrationsFolder: "./drizzle" });
  } finally {
    await client.close();
  }
}

if (import.meta.main) {
  const url = Bun.env.DATABASE_UNPOOLED_URL || Bun.env.DATABASE_URL;
  if (!url) throw new Error("Set DATABASE_UNPOOLED_URL or DATABASE_URL.");
  await migrateDatabase(url);
  console.log(`Migrations applied to ${new URL(url).host}.`);
}
