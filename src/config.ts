import { createEnv, e, secret } from "@hyper/env";

/** Reads and checks every environment variable the server uses. Throws on boot if one is wrong. */
export function loadConfig(source: Record<string, string | undefined> = Bun.env) {
  return createEnv({
    source,
    server: {
      // Production is the default, so a deployment that sets nothing still gets Secure cookies.
      NODE_ENV: e.enum(["production", "development", "test"], { default: "production" }),
      PORT: e.port({ default: 8080 }),
      LOG_LEVEL: e.enum(["trace", "debug", "info", "warn", "error", "fatal"], { default: "info" }),
      DATABASE_URL: secret(e.url({ protocols: ["postgres", "postgresql"] })),
      SESSION_SECRET: secret(e.string({ minLength: 32 })),
      PUBLIC_URL: e.url({ protocols: ["http", "https"], optional: true }),
      UNKEY_REGION: e.string({ default: "local" }),
      UNKEY_DEPLOYMENT_ID: e.string({ default: "local" }),
    },
  });
}

export type Config = ReturnType<typeof loadConfig>;
