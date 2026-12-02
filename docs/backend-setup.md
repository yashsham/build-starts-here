# Backend setup and operations

## Requirements

- Node 22+ (the project is developed on Node 24)
- npm 10+
- A Supabase project (optional locally, required in production)
- Cloudflare account/Wrangler only for deployment

## Local development

```bash
npm install
copy .dev.vars.example .dev.vars   # Windows; use cp elsewhere
npm run dev                        # http://localhost:8080
```

`.dev.vars` is git-ignored. `vite dev` and Vitest read the same names from the
shell environment, so either mechanism works.

Smoke checks while the dev server runs:

```bash
curl http://localhost:8080/api/v1/health
curl "http://localhost:8080/api/v1/sources?limit=2"
curl http://localhost:8080/api/v1/openapi.json
```

The API is mounted inside the Worker entry (`src/server.ts`), so it is available
in dev, `vite preview` and the built Worker without a second process.

## Configuration

Validated by `src/server/config/env.ts` at boot. Invalid configuration produces
a `503 CONFIGURATION_ERROR` envelope with field names only — never values.

| Variable                              | Required    | Notes                                          |
| ------------------------------------- | ----------- | ---------------------------------------------- |
| `APP_ENV`                             | no          | `development` (default), `test`, `production`  |
| `APP_VERSION`                         | no          | Default `0.1.0`; surfaced in health            |
| `REQUEST_TIMEOUT_MS`                  | no          | 1000–25000, default 10000                      |
| `DEFAULT_WORKSPACE_ID`                | no          | Default `default`                              |
| `SUPABASE_URL`                        | prod        | `https://<ref>.supabase.co`                    |
| `SUPABASE_PUBLISHABLE_KEY`            | no          | Browser-safe; used for health probes           |
| `SUPABASE_ANON_KEY`                   | no          | Legacy alias for the publishable key           |
| `SUPABASE_SERVICE_ROLE_KEY`           | prod        | Server-only; required for writes               |
| `GROQ_API_KEY` / `NVIDIA_API_KEY`     | no          | Enables the adapter; absent = disabled         |
| `GROQ_MODEL` / `NVIDIA_MODEL`         | no          | Defaults defined in the schema                 |
| `AI_GATEWAY_URL` / `AI_GATEWAY_TOKEN` | no          | Reserved for a gateway-based setup             |
| `DISCOVERY_PROVIDER`                  | no          | `none` (default), `demo`, `upload`, `licensed` |
| `LICENSED_PROVIDER_ID`                | conditional | Required when mode is `licensed`               |
| `LICENSED_PROVIDER_BASE_URL`          | conditional | Required when mode is `licensed`               |
| `LICENSED_PROVIDER_API_KEY`           | conditional | Required when mode is `licensed`               |

Rules enforced:

- production requires `SUPABASE_URL` **and** `SUPABASE_SERVICE_ROLE_KEY`;
- a Supabase key without a URL is rejected;
- licensed mode requires all three licensed fields together.

### Secrets policy

- Server-side secrets use unprefixed names. `VITE_*` values are bundled into
  browser code and must contain only public configuration.
- Never put the service-role key, AI keys or provider keys in `VITE_*`, source
  code, docs, tests or responses.
- The safe view returned by health/logs (`describeConfig`) exposes only booleans
  and the Supabase host.
- Store deployment secrets with `npx wrangler secret put <NAME>`; never commit
  `.dev.vars`.
- If a privileged Supabase personal access token has ever been shared, revoke it
  in the Supabase dashboard and create a new one. A personal access token is not
  a runtime credential: the Worker uses the project's service-role key.

## Database

The schema is version-controlled under `supabase/migrations/` and documented in
`docs/database.md` (tables, constraints, indexes, RLS, retention, setup).

- `20261202090000_edxso_core_schema.sql` — core tables, keys, constraints, indexes.
- `20261202100000_edxso_rls_policies.sql` — row-level security and ownership policies.
- `20261202110000_edxso_seed_and_retention.sql` — labelled development seed data and the retention helper.

Apply them in numeric order to the Supabase project (via the SQL editor or the
Lovable editor when the managed database is connected). See `docs/database.md`
for the full setup and ownership model.

Until those tables and a service-role key exist, the API intentionally keeps
discovery endpoints at `501`. Health reports Supabase as `not_configured`
locally and `503` if it fails in production.

## Quality gates

```bash
npx tsc --noEmit
npm test
npm run build
```

`npm test` runs the existing UI tests in jsdom and the API tests in the Node
environment. Backend test files must start with `// @vitest-environment node`.

## Deployment

`vite build` emits a Cloudflare Worker (`nodejs_compat`, assets binding) with
Hono bundled. Provide bindings through the Cloudflare dashboard or
`wrangler secret put`, not through committed config. Health is a safe readiness
probe; it returns `503` until required production dependencies are configured and
reachable.

## Troubleshooting

| Symptom                                   | Cause                                                  | Fix                                                                |
| ----------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------ |
| `503 CONFIGURATION_ERROR` at boot         | Invalid/missing mandatory binding                      | Read the JSON log `details` (field names only) and add the binding |
| Health `degraded`                         | Optional dependency failed (e.g. Supabase unreachable) | Restore the dependency; the service still serves reads             |
| Health `unhealthy` (production)           | Supabase required and failing                          | Restore Supabase or roll back                                      |
| `501 NOT_IMPLEMENTED` on discovery        | Expected: orchestration module not built yet           | No action; the contract is stable                                  |
| `window is not defined` when adding tests | Missing `// @vitest-environment node`                  | Add the pragma to backend test files                               |
