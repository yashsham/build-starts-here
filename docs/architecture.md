# Backend architecture

## Shape

A modular monolith running inside one Cloudflare Worker. No queues, Durable
Objects, cron workers or microservices. The TanStack Start UI and the JSON API
share the Worker; `src/server.ts` routes `/api/*` to Hono and everything else to
SSR.

```
src/server.ts                 Worker entry: /api/* -> Hono, else SSR
src/server/
  app.ts                      Hono composition, middleware, error boundary
  container.ts                Composition root (dependency injection)
  config/env.ts               Zod-validated bindings + safe summary
  routes/                     HTTP wiring only
  controllers/                Request parsing -> service call -> envelope
  services/                   Application logic (health, source registry)
  domain/
    entities/                 DiscoveryRun, DiscoveredPost, CommenterProfile,
                              PostCommenterRelationship, ProfileAnalysis,
                              RelevanceScore, DataSource
    value-objects/            Pagination, provenance, profile identity
    interfaces/               Repository, provider and service ports
  repositories/supabase/      PostgREST gateway (fetch, no pg driver)
  providers/                  Provider adapters (planned; interfaces defined)
  validators/                 Zod schemas + typed request parsing
  middleware/                 Request ID, logging, timeout, error handler
  openapi/document.ts         OpenAPI 3.1 contract
  utils/                      Errors, responses, retry, timeout, concurrency
```

Dependencies point inward: routes → controllers → services → domain ports.
Controllers never contain business rules, and domain code imports nothing from
Hono, Supabase or `fetch`.

## Request lifecycle

1. `requestId` accepts a valid `x-request-id` or generates a UUID.
2. `requestLogger` times the request; failures are logged once by the error
   handler instead.
3. `requestTimeout` races the handler against the configured budget.
4. Route → controller parses params/query/body with Zod.
5. Controller calls a service through the container.
6. Controller returns `{ data, meta }`; errors propagate to `onError`.

## Persistence

Supabase is reached over HTTPS through `SupabaseGateway` (PostgREST), because
Workers cannot open raw Postgres sockets. Repositories will translate pagination
to `range()` and use `Prefer: resolution=merge-duplicates` for idempotent
upserts. The service-role key is server-only and never enters a response, log or
browser bundle.

## Identity and deduplication

`resolveProfileIdentity` produces, in priority order:

1. `url:<canonical LinkedIn URL>` — lowercased host/path, no query, fragment or
   trailing slash;
2. `provider:<provider id>` when no usable URL exists;
3. `provisional:<name>|<organisation>` — explicitly labelled and never used to
   destructively merge records.

A commenter may appear under many posts: profiles are upserted on
`(workspaceId, identityKey)` while `PostCommenterRelationship` rows are unique
per `(postId, commenterId)`. Deduplication fills missing facts and never deletes
or rewrites relationships.

## Providers

Ports exist for post search, commenter retrieval, profile enrichment, LLM
completion and embeddings. Adapters must declare capabilities and completeness
honestly. A provider is `configured_unverified` until a real verification call
succeeds. The foundation implements no LinkedIn retrieval and no scraping.

## Reliability

- Retry: exponential backoff with jitter, bounded attempts, opt-in predicate for
  idempotent operations only.
- Bounded concurrency: `mapWithConcurrency` caps in-flight provider calls.
- Timeouts: request-level race plus abortable per-call `withTimeout`.
- Logging: single-line JSON with recursive redaction of key/token/secret names.

## Configuration

`loadConfig` reads Cloudflare bindings (preferred) and falls back to
`process.env` for `vite dev`/Vitest. Rules:

- production requires `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`;
- a Supabase key without a URL is rejected;
- `DISCOVERY_PROVIDER=licensed` requires all three licensed fields;
- AI providers stay disabled when their keys are absent.

`describeConfig` is the only view safe to return or log; it reports booleans and
the Supabase host, never key material.

## Not in this phase

Run orchestration, repository implementations, AI analysis, scoring, upload
parsing, provider adapters and the database schema. Discovery routes validate
input and return `501` with the planned module name.
