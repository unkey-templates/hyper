# Hop: a team link shortener

![The Hop dashboard: click totals, a form for a new link, and a list of links with their trends](docs/screenshot.png)

**[Try the live demo](https://hyper.unkeytemplates.com/demo)**. It has sample data and needs no account.

Hop turns long URLs into short ones on your own domain and shows your team what gets clicked. It is a complete app you can run as it is, and a starting point for your own [Hyper](https://hyperjs.ai) app on Unkey.

- **Short links** with a slug you pick or a random one, a last day, an archive, and a QR code.
- **Click stats** for 7, 30, or 90 days: per day, by referrer, and by device. Bots are left out. IP addresses are never stored.
- **A dashboard for your team** with sign-in and invites. It works on a phone, in dark mode, and without JavaScript.
- **A public demo** at `/demo`, so visitors can try the dashboard without an account.
- **An API** at `/v1`, described by an OpenAPI 3.1 document. Unkey checks the API keys, the rate limits, and the requests before they reach the app.

It runs on [Bun](https://bun.com) with Hyper, Drizzle, Postgres, Zod, and Preact for server-rendered pages.

## Run it locally

You need Bun 1.5.0 and Docker.

```bash
git clone https://github.com/unkey-templates/hyper.git
cd hyper
cp .env.example .env
bun install
docker compose up -d --wait
bun run db:migrate
bun run db:seed
bun run dev
```

Open http://localhost:8080 and sign in as `ada@example.com` with the password `correct horse battery`.

The demo at http://localhost:8080/demo needs no account and no sample data in the database.

The seed only runs on an empty local database. To start without sample data, skip it and create your own account:

```bash
bun run user:create --email you@example.com --name "Your Name"
```

Run the same checks as CI:

```bash
bun run check         # lint, format, types, migrations, tests, and build
./scripts/smoke.sh    # runs the production build and checks it over HTTP
```

The tests use the Postgres from `docker compose`. They make a separate `hop_test` database and leave your data alone.

## Deploy to Unkey

You need an [Unkey](https://app.unkey.com) workspace with a Compute plan, a Postgres database, and this repository on your GitHub account. [Fork it](https://github.com/unkey-templates/hyper/fork) or push your own copy.

Unkey finds Bun in `package.json` and `.bun-version` and builds the app with Railpack. You don't need a Dockerfile.

The server stops at startup without `DATABASE_URL` and `SESSION_SECRET`, so do these steps in order.

### 1. Create the app

Use [Unkey CLI](https://www.unkey.com/docs/platform/cli/install) 2.1.1:

```bash
npm install -g unkey@2.1.1
unkey login
unkey github install
```

Open the URL that `github install` prints, install the Unkey GitHub App, and give it access to your repository. You do this once per workspace. Then create the project and the app:

```bash
unkey projects create --name="Hop" --slug=hop

unkey apps create --project=hop --name=web --slug=web \
  --git='{"repository":"<owner>/<repo>","defaultBranch":"main"}'
```

Tell Unkey where the health check and the OpenAPI document are, and give each environment its own session secret:

```bash
for env in production preview; do
  unkey environments settings update --project=hop --app=web --environment=$env \
    --healthcheck='{"method":"GET","path":"/healthz"}' \
    --openapi-spec-path=/openapi.json

  unkey environments variables set --project=hop --app=web --environment=$env \
    --variables="[{\"key\":\"SESSION_SECRET\",\"value\":\"$(openssl rand -base64 32)\"}]"
done
```

In the dashboard, variables are on the app's **Environment variables** page. Under **App settings**, the health check is in **Environments** and the OpenAPI spec path is in **Advanced**.

### 2. Connect Postgres

On the project's **Databases** page, add a PlanetScale Postgres database. A workspace admin has to connect the PlanetScale account first. Then click **Connect app** and pick one branch for production and another for preview. If the database has only one branch, open its page and click **Create preview branch** first, which PlanetScale bills separately. With the same branch for both, previews change your production data.

Under **Advanced options**, set **Read-write URL** to `DATABASE_URL` and **Unpooled URL** to `DATABASE_UNPOOLED_URL`. This step is not in the CLI.

For any other Postgres, set `DATABASE_URL` as a variable instead. A pooled URL works: the app does not use prepared statements, so PgBouncer in transaction mode can serve it.

### 3. Create the tables and the first account

The app never changes the schema at startup, and the credential Unkey gives a PlanetScale deployment cannot change it. Run the migrations from your machine with a database role that can. Use the direct URL, not the pooled one:

```bash
(
  export DATABASE_URL='postgres://...'
  bun run db:migrate
  bun run user:create --email you@example.com --name "Your Name"
)
```

The parentheses keep the URL out of the rest of your shell session, so later commands use your local database again. `db:migrate` prints the host it changed.

Do it for the preview branch too. When you change the schema later, migrate before you deploy the code that needs it.

### 4. Set up the gateway and deploy

Follow the next section to create a keyspace and apply the policies. Then deploy:

```bash
unkey deployments create --project=hop --app=web --environment=production
```

When the deployment is `ready`, open its domain and sign in. From then on, a push to `main` deploys to production, and a push to another branch gets a preview.

To serve links from your own domain, [add the domain](https://www.unkey.com/docs/compute/networking/custom-domains) to the app, set `PUBLIC_URL` in production, such as `https://go.example.com`, and deploy again. Copied links and QR codes then use it, on every domain the app answers on.

## API keys, rate limits, and OpenAPI checks

The app has no API key table, no key checks, and no rate limiter. The Unkey [gateway](https://www.unkey.com/docs/compute/gateway/overview) sits in front of the app and does all three. You choose what it does with a list of [policies](https://www.unkey.com/docs/compute/gateway/policies). It runs them from top to bottom and stops at the first one that says no.

This repository has the list ready in [`gateway/policies.json`](gateway/policies.json):

| Policy             | Applies to    | What it does                                        |
| ------------------ | ------------- | --------------------------------------------------- |
| Key Auth           | `/v1/`        | Requires a valid Unkey API key                      |
| Rate Limit         | `/v1/`        | Allows each caller 100 requests a minute            |
| OpenAPI Validation | `/v1/`        | Rejects requests that don't match `/openapi.json`   |
| Rate Limit         | `POST /login` | Allows each IP address 10 sign-in attempts a minute |

Short links, the dashboard, `/demo`, `/healthz`, `/openapi.json`, and `/docs` stay public. The dashboard has its own sign-in, which has nothing to do with API keys.

### Create a keyspace and a key

A keyspace holds the keys for one API. The CLI still calls it an API.

```bash
unkey apis create --name="Hop"

unkey permissions create --name="Read links" --slug=links.read
unkey permissions create --name="Write links" --slug=links.write

unkey keys create --api-id=<api id> --name="Marketing site" \
  --external-id=marketing \
  --permissions=links.read,links.write
```

`apis create` prints an API ID (`api_...`) for `keys create`. The policies need the keyspace ID (`ks_...`) instead. Copy it from the keyspace's **Settings** page in the dashboard.

`keys create` shows the key once. Save it, and set it for the examples below:

```bash
export UNKEY_API_KEY='<the key>'
```

`--external-id` names the caller. Every key with the same external ID shares one rate limit, and links made with those keys show it as their creator.

### Apply the policies

```bash
KEYSPACE_ID=ks_...
POLICIES="$(sed "s/ks_REPLACE_ME/$KEYSPACE_ID/" gateway/policies.json)"

for env in production preview; do
  unkey gateway policies set --project=hop --app=web --environment=$env --policies="$POLICIES"
done
```

`policies set` replaces the whole list. The new list takes effect with the **next deployment**, so deploy again after every change.

### API keys

Callers send their key as a bearer token:

```bash
curl https://<your-domain>/v1/links \
  -H "Authorization: Bearer $UNKEY_API_KEY" \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com/launch","slug":"launch"}'
```

```json
{
  "id": "40210db8-ac94-469a-aaa3-cb992a721796",
  "slug": "launch",
  "shortUrl": "https://<your-domain>/launch",
  "url": "https://example.com/launch",
  "title": null,
  "status": "active",
  "createdBy": { "type": "api", "id": "marketing" },
  "expiresAt": null,
  "archivedAt": null,
  "createdAt": "2026-12-24T11:18:04.202Z",
  "updatedAt": "2026-12-24T11:18:04.202Z"
}
```

Without a valid key, the gateway answers and the app never sees the request:

```json
{
  "meta": { "requestId": "req_qcdq872va" },
  "error": {
    "code": "err:frontline:client:missing_credentials",
    "message": "Authentication required. Please provide a valid API key."
  }
}
```

With a valid key, the gateway passes the request on and adds an [`X-Unkey-Principal`](https://www.unkey.com/docs/compute/gateway/principal) header that says who is calling and what the key may do. [`src/api/principal.ts`](src/api/principal.ts) reads that header for every `/v1` route. Reading needs `links.read`. Creating, changing, and deleting need `links.write`. A request without the header gets a `401`, so a missing policy closes the API instead of opening it.

The gateway removes any `X-Unkey-` header a client sends, so callers cannot fake it. Requests that skip the gateway can. That means your own machine, and other apps in your project that call this one over a [private connection](https://www.unkey.com/docs/compute/networking/private-app-connections). Only connect apps you trust.

### Rate limits

The second policy counts requests per caller. `authenticatedSubject` is the external ID from the key, so it has to come after Key Auth:

```json
{
  "limit": 100,
  "windowMs": 60000,
  "identifiers": [{ "authenticatedSubject": {} }]
}
```

Responses carry `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`. Over the limit, the caller gets a `429` with `Retry-After`. To count by something else, such as the IP address or a plan stored on the key, see [rate limit policies](https://www.unkey.com/docs/compute/gateway/rate-limiting).

To give one customer a lower limit, set a [rate limit on their identity](https://www.unkey.com/docs/api-management/ratelimiting/key-and-identity-limits) with `autoApply` on. The gateway checks it as well as this policy, so it cannot raise anyone above 100. To allow more, raise `limit` in the policy.

### OpenAPI checks

Hyper builds `/openapi.json` from the same Zod schemas that validate requests in the app. After each deployment, Unkey reads the document from the path you set in step 1, and the third policy checks requests against it:

```json
{
  "meta": { "requestId": "req_8AXyW9c8M" },
  "error": {
    "code": "err:frontline:client:openapi_validation_failed",
    "message": "Query parameter 'limit' failed to validate: maximum: got 1,000, want 100"
  }
}
```

The policy comes after Key Auth, so a caller without a key gets a `401` and not a `400` about their request. If the spec path is not set, the policy does nothing. The app still validates every request itself, including rules a schema cannot express, such as a date in the future.

### Try the gateway on your machine

The gateway also runs [in Docker](https://www.unkey.com/docs/compute/gateway/local-development). [`gateway/local.toml`](gateway/local.toml) has the same policies. You need the ID of your keyspace and a [root key](https://www.unkey.com/docs/platform/root-keys/configure) that can verify its keys. Without that permission, the gateway rejects every key as invalid. With the app running on port 8080:

```bash
curl -o gateway/openapi.json http://localhost:8080/openapi.json

# Not exported, because the Unkey CLI would use this root key instead of your login.
UNKEY_ROOT_KEY=unkey_... UNKEY_KEYSPACE_ID=ks_... docker compose --profile gateway up -d

curl http://localhost:3000/v1/links -H "Authorization: Bearer $UNKEY_API_KEY"
```

If every request ends in a timeout on Linux, your firewall is blocking containers from port 8080 on the host.

To call the API without a gateway, send the header yourself. This only works on your machine:

```bash
curl http://localhost:8080/v1/links \
  -H 'X-Unkey-Principal: {"version":"v1","subject":"local","type":"API_KEY","source":{"key":{"keyId":"key_local","keySpaceId":"ks_local","meta":{},"permissions":["links.read","links.write"]}}}'
```

## API

Browse it at `/docs`.

| Method | Path                  | What it does                                                                |
| ------ | --------------------- | --------------------------------------------------------------------------- |
| GET    | `/v1/links`           | Lists links, newest first. Takes `limit`, `cursor`, `q`, and `status`.      |
| POST   | `/v1/links`           | Creates a link from `url`, and optionally `slug`, `title`, and `expiresAt`. |
| GET    | `/v1/links/:id`       | Returns one link.                                                           |
| PATCH  | `/v1/links/:id`       | Changes `url`, `title`, `expiresAt`, or `archived`. The slug is permanent.  |
| DELETE | `/v1/links/:id`       | Deletes the link and its clicks.                                            |
| GET    | `/v1/links/:id/stats` | Returns clicks for the last `days` days, from 1 to 90.                      |

Errors from the app are [problem details](https://www.rfc-editor.org/rfc/rfc9457) with a stable `code`:

```json
{
  "type": "about:blank",
  "title": "Slug already in use.",
  "status": 409,
  "detail": "Another link uses \"launch\".",
  "instance": "/v1/links",
  "code": "slug_taken",
  "fix": "Pick a different slug, or leave it out to get a random one."
}
```

Errors from the gateway have the `meta` and `error` shape shown above.

## Environment variables

| Variable                | What it does                                                                             | Default                  |
| ----------------------- | ---------------------------------------------------------------------------------------- | ------------------------ |
| `DATABASE_URL`          | Postgres for the running app. A pooled URL is fine. Required.                            |                          |
| `SESSION_SECRET`        | Signs session cookies. At least 32 characters. Changing it signs everyone out. Required. |                          |
| `DATABASE_UNPOOLED_URL` | Direct Postgres URL for `bun run db:migrate`.                                            | `DATABASE_URL`           |
| `PUBLIC_URL`            | The origin of your short links, such as `https://go.example.com`.                        | The host of each request |
| `PORT`                  | The port to listen on. Unkey sets it.                                                    | `8080`                   |
| `LOG_LEVEL`             | `trace`, `debug`, `info`, `warn`, `error`, or `fatal`.                                   | `info`                   |
| `NODE_ENV`              | `production` turns on `Secure` cookies. `bun run dev` sets `development`.                | `production`             |

`UNKEY_REGION` and `UNKEY_DEPLOYMENT_ID` come from Unkey and go into the logs.

## How it works

```text
gateway/             the Unkey policies, for deployments and for your machine
drizzle/             SQL migrations, written by bun run db:generate
src/
  server.ts          reads the config, opens the database, and listens on 0.0.0.0
  app.ts             puts the routes, logs, health check, and error pages together
  config.ts          checks every environment variable at startup
  api/               the /v1 routes, the gateway principal, and the OpenAPI document
  auth/              passwords, sessions, users, and invites for the dashboard
  links/             links, slugs, clicks, and stats, shared by the API and the dashboard
  web/               pages, forms, and charts, rendered on the server
  demo/              the public demo: sample data and what its forms do
  client/            the CSS and the scripts the pages load
  db/                the schema, the connection, migrations, and sample data
  hyper/             Hyper's source, which its CLI copies into your project
test/                tests that run the app against a real Postgres
```

**Hyper lives in your repository.** `src/hyper` is not a package. Change it with the CLI, and don't edit it by hand, so updates stay simple:

```bash
bunx @usehyper/cli@1.4.0 diff
bunx @usehyper/cli@1.4.0 update
```

**The demo is the dashboard with made-up data.** `/demo` draws the components in `src/web/pages` in the visitor's browser. Links they create, edit, or delete stay in that tab until they reload. The demo routes get no database and no session, so they cannot show real links, and `/app` still needs an account. The countries on a link page are the one thing only the demo has: Hop does not record them. `/` opens the demo for visitors and the dashboard for signed-in teammates.

For a private team, turn the demo off: remove `demoRoutes()` from `src/app.ts`, send `/` to `/app` in `src/web/routes.tsx`, and take the demo card out of `src/web/pages/signed-out.tsx`.

**The health check tells you about the database but does not depend on it.** `GET /healthz` answers `200` while the process can serve. Unkey restarts instances that fail their check, and a restart does not fix a database. When Postgres is down, you see it in the body:

```json
{
  "status": "ok",
  "uptimeMs": 61204,
  "timestamp": "2026-12-24T11:18:03.882Z",
  "checks": { "database": { "status": "fail", "durationMs": 1.7, "required": false } }
}
```

**Shutdown loses nothing.** Visitors are redirected without waiting for their click to be saved. On `SIGTERM` the server stops taking requests, finishes the ones in flight, saves the clicks that are still on their way, and closes the database.

**Stats come straight from the clicks table.** With 3 million clicks in 60 days, the totals on the dashboard take about 0.7 seconds. If you get there, add a table with one row per link and day, and count from that.

**Logs are one JSON line per request**, with `unkey_request_id` to find the same request in the Unkey dashboard.

## For coding agents

See [AGENTS.md](AGENTS.md).

## Learn more

- [Hyper docs](https://hyperjs.ai)
- [Unkey compute](https://www.unkey.com/docs/compute)
- [Gateway policies](https://www.unkey.com/docs/compute/gateway/policies)
- [PlanetScale on Unkey](https://www.unkey.com/docs/compute/integrations/planetscale/overview)
- [Unkey for agents](https://unkey.com/agents)

## License

[MIT](LICENSE)
