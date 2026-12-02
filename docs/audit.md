# EDXSO LinkedIn School Influencer Discovery Tool

## 1. Repository Audit Report

**Audit date:** 1 December 2026  
**Audited tree:** working tree at commit `b617757` plus uncommitted local changes (`src/components/*`, `src/routes/*`, `src/lib/*`, tests)  
**Auditor role:** senior software architect (read-only inspection)

> This document is an audit, not a change log. No application source files were modified
> during this phase. The companion documents are
> [architecture.md](./architecture.md) and [implementation-plan.md](./implementation-plan.md).

---

## 2. Executive summary

The repository contains a **complete, well-presented front-end prototype** of the EDXSO
workspace and a **deliberately compliant demonstration/manual data path**. It does **not**
yet contain a working discovery pipeline: there is no server API, no persistence, no
provider integration, no AI analysis, and no real ranking engine.

What exists is valuable and should be preserved:

- A polished TanStack Start + React 19 + Tailwind v4 application with nine routed screens.
- A typed client-side domain model for posts, commenters and post-commenter relationships.
- A labelled demo dataset (5 posts, 12 profiles, 23 relationship rows).
- CSV/JSON import with deduplication by profile URL and relationship preservation.
- Client-side CSV/JSON export with relationship rows.
- Compliance-aware UX: no scraping is attempted and the limitation is stated in the UI.
- A working Cloudflare-compatible production build (Nitro `nodejs_compat` worker + assets).
- 15 passing unit/route tests.

The main gaps are architectural rather than cosmetic:

1. **No backend boundary.** All logic runs in the browser; `src/lib/discovery-api.ts` is a
   synchronous in-memory service, not an API client or server API.
2. **No persistence.** Runs, uploads and history die on reload. There is no database.
3. **No AI or semantic analysis.** Scores displayed for demo/upload data are supplied by the
   dataset, not computed. The "AI Analysis" stage is inferred from the presence of fields.
4. **No acquisition adapter.** "Post discovery" is a label on static/demo data. Provider
   interfaces and completeness tracking do not exist.
5. **Source facts and AI judgements are conflated** in a single `DiscoveryCommenter` type
   (`relevanceScore`, `rationale`, `confidence` sit beside name/role/organisation).
6. **Governance conflicts must be resolved before implementation**: the repo's `AGENTS.md`
   mandates Lovable's AI gateway, while the assignment prefers Groq/NVIDIA with Cloudflare
   AI Gateway. The architecture must stay provider-neutral and make the gateway a
   configuration choice.

**Verdict:** proceed with an incremental modular-monolith implementation behind the existing
UI. Do not rebuild the front end. The current code is a good presentation shell around a
missing domain/application/infrastructure core.

---

## 3. How the audit was performed

| Check               | Command                        | Result                                                                 |
| ------------------- | ------------------------------ | ---------------------------------------------------------------------- |
| Unit/route tests    | `npm test`                     | **Pass** — 3 files, 15 tests                                           |
| Type check          | `npx tsc --noEmit`             | **Fail** — 15 errors in 5 files                                        |
| Lint                | `npx eslint .`                 | **Fail** — 5,522 errors / 10 warnings, overwhelmingly CRLF vs Prettier |
| Production build    | `npm run build`                | **Pass** — Nitro worker + assets generated in ~3 s                     |
| Deployment artefact | `.output/server/wrangler.json` | Worker with `nodejs_compat`, static assets binding                     |

The type errors are real but localised: `exactOptionalPropertyTypes` violations in three
components/routes, index-signature access in `discovery-model.ts`, and one possibly-undefined
array access in a test. None indicate a broken runtime; they should still be fixed before new
work so that the compiler can act as a safety net.

The lint failure is almost entirely line endings (files are CRLF, Prettier expects LF). It is
a repository hygiene issue, not a code-quality signal. It will drown out real lint findings
until normalised.

The build proves the current stack can ship to Cloudflare Workers. This is the strongest
argument for keeping TanStack Start as the single deployable rather than introducing a second
service.

---

## 4. Technology inventory

| Layer         | What is present                                                             | Assessment                                   |
| ------------- | --------------------------------------------------------------------------- | -------------------------------------------- |
| UI framework  | React 19.2, TanStack Router 1.170, TanStack Start 1.168                     | Modern, working; keep                        |
| Styling       | Tailwind v4, 46 shadcn/Radix primitives, custom EDXSO tokens                | Working; keep                                |
| State         | React context (`DiscoveryStoreProvider`) + `useState`                       | Fine for session UI; not a data layer        |
| Data fetching | `@tanstack/react-query` installed and provided, **but no queries are used** | Unused capability; ready for API integration |
| Validation    | `zod` installed, **not used for imports/contracts**                         | Available; add at boundaries                 |
| Backend       | None; TanStack Start server entry only wraps SSR errors                     | Missing                                      |
| API           | None (`createServerFn` and `/api` routes absent)                            | Missing                                      |
| Database      | None; no Supabase client, schema or migrations                              | Missing                                      |
| Auth          | None; CSRF middleware exists for server functions                           | Missing                                      |
| AI            | None; no Groq, NVIDIA, AI Gateway or prompt code                            | Missing                                      |
| Providers     | None; no outbound `fetch` for discovery                                     | Missing                                      |
| Tests         | Vitest + Testing Library; 3 test files                                      | Thin but meaningful                          |
| Deployment    | Nitro → Cloudflare Worker (`nodejs_compat`) + assets                        | Working; Lovable-hosted                      |
| Docs          | `README.md` (Lovable boilerplate), `roadmap.md`, `src/routes/README.md`     | No architecture docs                         |

### Environment and secrets

- No `.env`, `.dev.vars`, `.env.example`, or documented binding list exists.
- No secret names are referenced in code (good: nothing leaked).
- `src/start.ts` contains a comment describing how Lovable Cloud would inject
  `attachSupabaseAuth`; it is **not** enabled.
- `.gitignore` correctly excludes `.dev.vars`, `.wrangler/`, `.output`, `.tanstack`.

### Repository hygiene

- Two lockfiles are committed: `package-lock.json` and `bun.lock` (plus `bunfig.toml`).
  This is a reproducibility hazard; pick one package manager.
- `src/routeTree.gen.ts` is generated and modified in the working tree; do not hand-edit.
- `src/components/ui/*` is mostly unused template surface area; harmless, but it inflates the
  bundle and review surface.
- `src/components/analysis/score-breakdown.tsx` is dead code (no imports).
- `discoveryService.getHistory` is implemented but unused.

---

## 5. What is implemented

### 5.1 Application shell and navigation

- `src/routes/__root.tsx` provides the HTML shell, metadata, error/not-found boundaries,
  `QueryClientProvider`, and `DiscoveryStoreProvider`.
- `src/components/layout/*` implements a responsive sidebar/header shell.
- Nine routes are registered and covered by a route-matching test:
  `/`, `/discovery`, `/results`, `/ranked`, `/posts`, `/history`, `/sources`,
  `/exports`, `/settings`.

### 5.2 Domain-oriented client model

`src/lib/discovery-model.ts` defines:

- `SourceType`: `authorized-provider | linkedin-urls | uploaded-dataset | demo-dataset`.
- `DiscoveryPost`, `DiscoveryCommenter`, `PostCommenterRelationship`, `DiscoveryDataset`.
- `DiscoveryRun` with stages, counts, logs and an optional dataset.
- `WorkflowStage` and `StageStatus`.
- `normalizeDataset()` with identity maps and `Set`-based relationship dedupe.
- `parseDatasetFile()` for `.json` and `.csv`, including a hand-written quoted-CSV parser.
- `isLinkedInUrl()`, `relationshipsForPost()`, `postsForCommenter()`.

This is a reasonable seed for a domain model. Its weaknesses are addressed in
[architecture.md](./architecture.md): conflated facts/assessments, missing provenance,
missing extraction status, weak URL canonicalisation, and O(E) lookups in UI loops.

### 5.3 In-memory run service

`src/lib/discovery-api.ts` provides a `DiscoveryService` singleton with:

- `createRun()` that builds six workflow stages from dataset counts.
- Source-specific compliance messages and activity logs.
- `exportJson()` and a relationship-oriented `exportCsv()`.
- A `getHistory()` sorter.

It is synchronous and browser-local. It is **not** an HTTP API and should not be treated as
the future server contract.

### 5.4 Import and export

- CSV/JSON upload is parsed entirely client-side (`File.text()`), with friendly errors and a
  downloadable CSV template.
- CSV import maps flexible headers, deduplicates profiles by `profileUrl` (falling back to a
  supplied ID), and rebuilds relationships from `postIds` or relationship rows.
- CSV export writes one row per relationship plus orphan post/commenter rows.
- JSON export writes `{ posts, commenters, relationships }`.
- Downloads use an object URL; no server round-trip and no export record.

### 5.5 Demo and compliance UX

- `src/lib/demo-dataset.ts` contains explicitly labelled `[DEMO DATA]` posts and `[DEMO]`
  profiles.
- The UI repeatedly states that no scraping, credential capture, CAPTCHA bypass or LinkedIn
  search is performed.
- `src/routes/sources.tsx` shows a provider as "Not Configured" and disables configuration.
- `src/routes/settings.tsx` documents in-memory-only retention and offers a session purge.

This is aligned with the assignment's acquisition constraint and should be retained.

### 5.6 Results, ranking, and analysis presentation

- `CommenterTable` supports search, indicator-category filter, score-tier filter, sorting,
  pagination, selection and a profile drawer.
- `ProfileDrawer` shows evidence, associated posts and a LinkedIn link.
- `ComparisonView` compares up to three selected profiles.
- `Ranked` route reuses the table with selection for comparison.
- `RelevanceScore` renders tiers (`high >= 75`, `medium >= 50`, otherwise low).

Important: the word "ranked" currently means "sorted by a score that came from the input
file". No ranking algorithm runs.

### 5.7 Server and deployment scaffolding

- `src/server.ts` wraps the TanStack Start server entry, normalises swallowed h3 errors, and
  renders a branded error page.
- `src/start.ts` installs error and CSRF middleware for server functions.
- The Nitro build emits `.output/server/index.mjs`, `wrangler.json` with `nodejs_compat`,
  and a static assets binding.

### 5.8 Tests

- `src/test/discovery-model.test.ts`: profile dedupe across posts; no invented score.
- `src/test/discovery-workflow.test.ts`: demo run counts (5/12/23), bidirectional
  traceability, JSON/CSV export shape.
- `src/test/app-routing.test.tsx`: all nine routes resolve to a non-root match.

Tests are fast and meaningful for the current model, but do not cover CSV parsing edge cases,
URL validation, provider contracts, ranking, API behaviour, persistence, or UI interactions.

---

## 6. What is incomplete or simulated

| Capability            | Current state                                                        | Evidence                                    |
| --------------------- | -------------------------------------------------------------------- | ------------------------------------------- |
| Pipeline execution    | Simulated with `setTimeout` progress (15 → 40 → 70 → 100%)           | `src/routes/discovery.tsx`                  |
| Stage statuses        | Derived from dataset counts and source type, not from executed steps | `createStages()` in `discovery-api.ts`      |
| Activity log          | Hardcoded per source, with stale counts                              | `generateInitialLogs()`                     |
| Post discovery        | Demo dataset or user file only                                       | `createRun()`                               |
| Commenter extraction  | Parsed from user file; no retrieval                                  | `csvToDataset()` / `normalizeDataset()`     |
| Profile enrichment    | Only fields present in input                                         | `DiscoveryCommenter`                        |
| AI analysis           | Not performed; pre-existing fields are displayed                     | "analysed" = has score/rationale/indicators |
| Semantic relevance    | Keyword-ish category filters only                                    | `CommenterTable` indicator filter           |
| Ranking               | Sort by supplied score                                               | `filteredCommenters.sort()`                 |
| Persistence           | React state only                                                     | `DiscoveryStoreProvider`                    |
| History               | In-memory array seeded with a demo run on mount                      | `discovery-store.tsx`                       |
| Exports               | Ephemeral browser blobs                                              | `export-dialog.tsx`                         |
| API                   | None                                                                 | no server functions/routes                  |
| Auth/authorisation    | None                                                                 | no session handling                         |
| Rate limiting/retries | None                                                                 | no outbound calls                           |
| Provenance            | One free-text `source` string per post                               | model                                       |
| Completeness          | Not modelled                                                         | model                                       |

### Known inconsistencies and defects

1. **Relationship count mismatch.** The demo dataset and tests have **23** relationships
   (5 + 5 + 4 + 4 + 5), but the UI copy in `discovery-api.ts` and `sources.tsx` says **22**.
2. **Demo profile links are clickable** and point at fabricated `linkedin.com/in/...-demo`
   URLs. The `[DEMO]` name label helps, but a click leads to a non-existent page. Demo links
   should be visually non-navigable or clearly marked as samples.
3. **Demo provenance is not global in the results view.** The run source appears in history,
   but the results table does not carry a persistent "DEMO DATA" banner.
4. **Privacy copy overstates isolation.** `settings.tsx` says no data is sent to third-party
   analytics, while `reportLovableError()` can forward runtime errors to Lovable telemetry.
   The wording needs legal review before launch.
5. **CSV formula injection.** `csvCell()` escapes quotes but does not neutralise cells
   beginning with `=`, `+`, `-`, or `@`.
6. **URL canonicalisation is weak.** `normalizeUrl()` only forces HTTPS and strips a trailing
   slash; it does not lowercase the host, remove tracking parameters, fragments, or
   locale prefixes. Identity resolution is therefore fragile.
7. **Profile URLs are not restricted to LinkedIn on import.** `isLinkedInUrl()` validates only
   the manual URL form; dataset imports accept any HTTPS host as a profile URL.
8. **No size/structure limits on uploads.** A large file is parsed synchronously on the main
   thread; the CSV parser is O(n) but can block the UI.
9. **UI lookup cost.** `postsForCommenter()` is called once per rendered row and scans all
   relationships each time. At demo scale it is invisible; at 500 profiles it is wasteful.
10. **Exports lack provenance and analysis fields.** The CSV/JSON cannot answer "which model,
    prompt version, source, and evidence produced this score?".
11. **Test baseline expects 23 relationships** while product copy says 22; the test is
    correct, the copy is not.
12. **Dead code**: `score-breakdown.tsx`; unused `getHistory()`.
13. **Two lockfiles** and no documented environment contract.

None of these require a rewrite. They are targeted fixes and model extensions.

---

## 7. What is missing against the required system

| Requirement                       | Status           | Notes                                              |
| --------------------------------- | ---------------- | -------------------------------------------------- |
| Phrase input                      | Present          | Validated in the UI only                           |
| Discover 5 recent relevant posts  | Missing          | Demo/upload only; no ranked recency logic          |
| Extract all available commenters  | Partial          | Only from uploaded/demo data                       |
| Deduplicate across posts          | Present (client) | URL-or-ID identity; no canonical key               |
| Preserve every relationship       | Present (client) | Set-based dedupe; no timestamps/status             |
| Enrich professional information   | Missing          | No enrichment provider                             |
| Semantic/LLM relevance analysis   | Missing          | No model calls                                     |
| Explainable rankings              | Partial          | Rationale is supplied, not generated               |
| CSV/JSON export with traceability | Partial          | Relationships exported; provenance missing         |
| Authorised provider abstraction   | Missing          | No ports/adapters                                  |
| Completeness tracking             | Missing          | No cursors/pages/truncation reasons                |
| Persistence and history           | Missing          | Memory only                                        |
| API/controllers                   | Missing          | No server boundary                                 |
| Logging and error handling        | Partial          | UI logs; SSR error page; no structured server logs |
| Auth and authorisation            | Missing          | No users/workspaces/RLS                            |
| Rate limiting and retries         | Missing          | No outbound calls                                  |
| Idempotency                       | Missing          | No request or record idempotency                   |
| Background processing             | Missing          | No queue/durable workflow                          |
| Observability and cost controls   | Missing          | No metrics/tokens/cost accounting                  |

---

## 8. Constraints that shape the implementation

1. **LinkedIn acquisition is the hard boundary.** There is no public LinkedIn API for
   arbitrary phrase-based post search or comment retrieval. The current demo/manual approach
   is the correct default. Any live adapter requires a licensed provider with contractual
   rights and a legal review. Scraping, session-cookie reuse, CAPTCHA bypass and rate-limit
   evasion are out of scope and must remain so.
2. **Lovable manages the repository's database and secrets.** `AGENTS.md` forbids adding or
   editing `supabase/migrations/` or `drizzle/` by hand. Schema changes must be requested
   through Lovable. This phase therefore proposes schema in documentation only.
3. **Lovable AI gateway policy.** `AGENTS.md` says model calls stay on Lovable's gateway and
   `LOVABLE_API_KEY` never reaches browser code. The assignment prefers Groq/NVIDIA behind
   Cloudflare AI Gateway. The only safe resolution is a provider-neutral `LlmProvider` port
   with a configurable adapter; the default adapter must follow the repository policy until
   the owner explicitly changes it.
4. **Cloudflare Workers runtime.** No filesystem, no long-lived sockets, no raw Postgres
   driver, CPU and subrequest limits, and a maximum of six simultaneous outbound connections.
   All I/O must use `fetch`, including Supabase's REST/PostgREST API.
5. **Single deployable.** The current Nitro build already produces a Worker with static
   assets. Splitting into separate services now would add operational cost without a scale
   justification.
6. **Preserve the UI.** The front end is the most mature part of the repository. The backend
   must be introduced behind it, not by replacing it.

---

## 9. Reuse and change map

### Reuse unchanged

- Route structure and route-level components.
- All layout, table, analysis and export presentation components.
- Demo dataset content (with labelling improvements).
- CSV/JSON import UX and template download.
- Error/not-found shells and CSRF middleware.
- Nitro/Cloudflare build configuration.

### Extend without breaking

- `src/lib/discovery-model.ts` → keep as a compatibility re-export; move canonical types to
  a domain module and split facts from assessments.
- `src/lib/discovery-api.ts` → keep `createRun`/export helpers temporarily; replace call
  sites with an API client and an application service.
- `src/lib/discovery-store.tsx` → keep as UI state; hydrate it from API responses instead of
  creating runs locally.
- `src/components/discovery/discovery-form.tsx` → keep validation and layout; submit to the
  API and show real stage progress.
- `src/components/tables/commenter-table.tsx` → keep presentation; switch lookups to indexed
  selectors and consume score breakdowns/evidence.

### Replace behind the UI

- Simulated progress → run status polling (optionally SSE).
- Hardcoded logs → `run_events` records.
- Client-only aggregation → server-side queries with pagination and ranking.
- Ephemeral exports → recorded exports with checksums and full provenance.

---

## 10. Baseline quality debt to clear first

These are small, low-risk tasks that should precede feature work:

1. Fix the 15 TypeScript errors (optional properties, index-signature access, test guard).
2. Normalise line endings and run Prettier so `eslint` reports real issues.
3. Choose one lockfile (`package-lock.json` **or** `bun.lock`) and document the package manager.
4. Correct 22 → 23 relationship copy, or better, derive the number from data.
5. Make demo links non-navigable (or label them as fabricated in the anchor text).
6. Add an `.env.example` listing **names** of required bindings, never values.
7. Add a short `docs/` index and keep architecture documents versioned with the code.

Clearing these gives a trustworthy baseline for the phased implementation plan.
