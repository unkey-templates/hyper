# Instructions for coding agents

This is Hop, a team link shortener on Hyper, Bun, Drizzle, and Postgres, deployed on Unkey. [README.md](README.md) explains the app, how to deploy it, and the gateway policies.

## Check your work

Every command must exit 0. The tests need the Postgres from `docker compose`.

```bash
bun install --frozen-lockfile
docker compose up -d --wait
bun run check
./scripts/smoke.sh    # needs a .env file and a migrated database
```

`bun run format` fixes formatting.

## Rules

- **Unkey owns API keys, API rate limits, and request checks.** Do not add an API key table, a key check, Hyper's rate limit component, or any other limiter. Change `gateway/policies.json` and `gateway/local.toml` instead, and keep the two the same.
- **Every `/v1` route goes in `src/api/routes.ts`.** The principal check there covers all of them. The method decides the permission: `links.read` for GET, `links.write` for the rest.
- **Dashboard sign-in is separate from API keys.** Sessions must not open `/v1`, and keys must not open `/app`.
- **`GET /healthz` stays 200 while the process can serve**, also when the database is down. Unkey restarts instances that fail it.
- **Do not migrate at startup or in the build.** Deployments cannot change the schema. Edit `src/db/schema.ts`, run `bun run db:generate`, commit `drizzle/`, and have the operator run `bun run db:migrate`.
- **Keep `prepare: false`** in `src/db/client.ts`. PgBouncer needs it.
- **`/demo` stays apart from real data.** It never reads the database, a session, or a secret, and its forms never leave the browser. It draws the same components as `/app`, so change those in `src/web/pages` and both follow. Code in `src/demo` and what it imports also runs in the browser: no Bun, Node, Zod, or database imports outside `routes.tsx` and `bundle.ts`.
- **Keep the OpenAPI document at 3.1**, and don't use lookaheads or backreferences in Zod patterns. The gateway cannot read them. A test checks this.
- **A new top-level path needs an entry in `RESERVED_SLUGS`** in `src/links/constants.ts`, or a link could hide it. A test checks this.
- **Don't edit `src/hyper`.** The Hyper CLI manages it. See the README.
- **Pin exact versions** in `package.json`. There is no Dockerfile. Unkey builds with Railpack.

## Deploy

Follow "Deploy to Unkey" in the README. `unkey login` needs a person: run `unkey login --no-browser`, give them the URL it prints, and wait. Then check that you are in the right workspace:

```bash
unkey whoami
unkey workspace list
```

A person also has to connect the database in the dashboard, run the migrations with their own credential, and copy the keyspace ID. Ask for these before the first deployment.

`unkey deployments create` returns an ID right away. Check it until `status` is `ready` or a final state such as `failed`:

```bash
unkey deployments get --deployment-id=<deployment id> --json
```

Then check the live app. Each command must exit 0:

```bash
unkey healthcheck https://<your-domain>/healthz
unkey healthcheck https://<your-domain>/login
unkey healthcheck https://<your-domain>/openapi.json
```

`GET https://<your-domain>/v1/links` without a key must answer `401` with `err:frontline:client:missing_credentials`. If the code is `missing_principal`, the policies are not live yet: apply them and deploy again.
