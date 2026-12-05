# EDXSO School Influencer Intelligence

A full-stack application for discovering, analysing, ranking, and exporting school-ecosystem influencers from authorized data sources.

> **Current live deployment:** https://linkedinedxso.aspect-ratio---video-resolution-calculator.workers.dev
>
> The deployment currently uses the clearly labelled demo discovery dataset. It does not scrape LinkedIn. A licensed/authorized provider can be enabled through configuration.

## Features

- Post discovery through demo, upload, manual, and licensed provider adapters
- Commenter extraction and profile enrichment
- AI-assisted profile analysis with Groq and NVIDIA fallback support
- Explainable relevance scoring and semantic ranking
- CSV and JSON exports with provenance and evidence traceability
- Supabase persistence with workspace-level authorization
- Authentication, email verification, and password-reset flows
- Structured logs, request correlation, metrics, and optional LangSmith tracing
- Cloudflare Worker deployment with bundled frontend assets

## Architecture

```text
Browser
   │
   ▼
Cloudflare Worker (TanStack Start + Hono API + static assets)
   │
   ├── Supabase (PostgreSQL, Auth, RLS)
   ├── Groq (primary LLM)
   ├── NVIDIA NIM (fallback LLM and embeddings)
   └── Licensed discovery provider (optional)
```

The application is deployed as one Cloudflare Worker. Nitro produces the server bundle and static assets, so the UI and API share one origin and do not require a separate Pages project.

## Tech stack

- React 19, TanStack Router, TanStack Start
- Hono API with Zod validation
- Cloudflare Workers and Wrangler
- Supabase Auth and PostgreSQL
- Tailwind CSS and Radix UI
- Vitest and Testing Library

## Requirements

- Node.js 22 (recommended) or Bun
- npm
- A Cloudflare account with Workers access
- A Supabase project
- Optional Groq and NVIDIA credentials

## Local development

```bash
npm ci
cp .dev.vars.example .dev.vars
```

Fill in `.dev.vars` with your local values, then start the app:

```bash
npm run dev
```

The application is available at `http://localhost:5173`.

Never commit `.dev.vars` or `.env`. Both are ignored by Git.

## Environment variables

### Application

| Variable | Required | Description |
|---|---:|---|
| `APP_ENV` | Yes | `development`, `test`, or `production` |
| `APP_VERSION` | Yes | Application version reported by health endpoints |
| `REQUEST_TIMEOUT_MS` | Yes | Server request timeout in milliseconds |
| `DEFAULT_WORKSPACE_ID` | Yes | Default workspace identifier |
| `DISCOVERY_PROVIDER` | Yes | `none`, `demo`, `upload`, or `licensed` |

### Supabase

| Variable | Required | Exposure |
|---|---:|---|
| `SUPABASE_URL` | Production | Server-side |
| `SUPABASE_PUBLISHABLE_KEY` | Yes | Server-side; browser-safe value |
| `SUPABASE_SERVICE_ROLE_KEY` | Production | Server-side secret only |
| `VITE_SUPABASE_URL` | Browser | Browser-safe |
| `VITE_SUPABASE_ANON_KEY` | Browser | Publishable/anon key only |

### AI providers

| Variable | Required | Exposure |
|---|---:|---|
| `GROQ_API_KEY` | Optional | Backend secret only |
| `NVIDIA_API_KEY` | Optional | Backend secret only |
| `EMBEDDING_API_KEY` | Optional | Backend secret only |
| `LANGSMITH_API_KEY` | Optional | Backend secret only |
| `AI_GATEWAY_URL` | Optional | Backend configuration |
| `AI_GATEWAY_TOKEN` | Optional | Backend secret only |

Never use a `VITE_` prefix for service-role keys, AI keys, licensed-provider credentials, or gateway tokens.

## Cloudflare deployment

### 1. Authenticate

```bash
npx wrangler login
```

### 2. Configure secrets

Create a temporary JSON object containing the required secret values, then upload it with Wrangler:

```bash
npx wrangler secret bulk <path-to-secrets.json>
```

Required production secrets:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY`
- `GROQ_API_KEY`
- `NVIDIA_API_KEY`
- `EMBEDDING_API_KEY`
- `LANGSMITH_API_KEY`

Secret values must never be committed to this repository.

### 3. Build and deploy

```bash
npm run deploy:cloudflare
```

This builds the Nitro Cloudflare bundle and deploys it using `wrangler.toml`. The current Worker is named `linkedinedxso` and is published through `workers.dev`.

### 4. Verify

```bash
curl https://<worker-url>/api/v1/health
curl https://<worker-url>/api/v1/health/ready
```

A healthy production deployment returns HTTP `200` and reports `status: "ok"`.

## Cloudflare configuration

`wrangler.toml` contains only non-secret configuration:

- Worker name and `workers.dev` publication
- Nitro server entry and static asset binding
- `nodejs_compat` compatibility flag
- Application and provider configuration
- Observability and CORS origins

Runtime secrets are managed separately by Cloudflare.

## Quality checks

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

The live-provider verification suite is intentionally separate because it makes real network calls and requires local credentials:

```bash
npm run verify:ai
```

## GitHub Actions

`.github/workflows/ci.yml` runs linting, type-checking, tests, and the production build on pushes and pull requests targeting `main`.

Cloudflare deployment remains an explicit local operation unless repository secrets and a protected GitHub environment are configured. This prevents an unreviewed push from replacing a production Worker.

## Database

Database schema, migrations, and RLS policies are managed through the connected Lovable/Supabase project. Existing migration files are retained in `supabase/migrations/` for reference.

For direct browser access to application tables, apply `docs/sql/enable-postgrest-role-grants.sql` through the Supabase SQL editor. API writes use the server-side service-role credential.

## Provider compliance

The application only uses configured and authorized sources. It does not perform unauthorized LinkedIn scraping. The current production deployment uses the demo provider; configure a licensed provider before presenting results as live market data.

## Documentation

- `docs/architecture.md` — backend architecture
- `docs/api.md` — API endpoints and contracts
- `docs/acquisition.md` — acquisition/provider layer
- `docs/post-discovery-engine.md` — post discovery workflow
- `docs/commenter-extraction-engine.md` — commenter extraction
- `docs/database.md` — persistence model
- `docs/backend-setup.md` — backend operations
- `docs/privacy.md` — privacy and data protection

## Deployment health endpoints

| Endpoint | Purpose |
|---|---|
| `/api/v1/health` | Overall status and dependency checks |
| `/api/v1/health/ready` | Required-dependency readiness |
| `/api/v1/health/dependencies` | Safe configuration summary |

## License and project management

This project is connected to [Lovable](https://lovable.dev). Database schema, generated files, AI-gateway integration, connectors, and secrets should be changed through Lovable rather than edited manually where applicable. Do not force-push or rewrite published git history.
