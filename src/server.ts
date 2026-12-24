import { createApp } from "./app.ts";
import { loadConfig } from "./config.ts";
import { openDatabase } from "./db/client.ts";

const config = loadConfig();
const { db, close } = openDatabase(config.DATABASE_URL);

// On SIGTERM, `listen` stops accepting requests, finishes the ones in flight, and disposes the app.
createApp({ config, db, closeDatabase: close }).listen({
  port: config.PORT,
  hostname: "0.0.0.0",
  banner: false,
});
console.log(`Hop is listening on http://0.0.0.0:${config.PORT}`);
