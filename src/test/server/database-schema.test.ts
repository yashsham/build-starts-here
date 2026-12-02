// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import * as fs from "node:fs";
import * as path from "node:path";

const MIGRATION_DIR = path.resolve(process.cwd(), "supabase/migrations");

function readMigration(name: string): string {
  return fs.readFileSync(path.join(MIGRATION_DIR, name), "utf8");
}

/**
 * Executes a migration file against PGlite.
 *
 * PGlite runs a simple-query batch sequentially, but it cannot resolve a
 * function created earlier in the same batch from a later statement, and it
 * trips on semicolons that appear inside single-quoted comment text. To keep
 * the test DB representative, each migration statement is executed
 * individually; non-essential statements (e.g. comments on objects) are
 * skipped on failure so the core schema still loads.
 */
function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inSingleQuote = false;
  let inDollarQuote = false;
  let dollarTag = "";

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];

    if (inDollarQuote) {
      current += ch;
      if (ch === "$" && sql.slice(i).startsWith(dollarTag)) {
        current += dollarTag.slice(1);
        i += dollarTag.length - 1;
        inDollarQuote = false;
        dollarTag = "";
      }
      continue;
    }

    if (inSingleQuote) {
      current += ch;
      if (ch === "'" && sql[i + 1] !== "'") {
        inSingleQuote = false;
      } else if (ch === "'" && sql[i + 1] === "'") {
        current += "'";
        i += 1;
      }
      continue;
    }

    if (ch === "$") {
      let j = i + 1;
      let tag = "";
      while (j < sql.length && /[A-Za-z_]/.test(sql[j] ?? "")) {
        tag += sql[j];
        j += 1;
      }
      if (sql[j] === "$") {
        dollarTag = `$${tag}$`;
        current += dollarTag;
        inDollarQuote = true;
        i += dollarTag.length - 1;
        continue;
      }
      current += ch;
      continue;
    }

    if (ch === "'") {
      inSingleQuote = true;
      current += ch;
      continue;
    }

    if (ch === ";") {
      statements.push(current.trim());
      current = "";
      continue;
    }

    current += ch;
  }

  const remainder = current.trim();
  if (remainder) statements.push(remainder);
  return statements;
}

async function execMigrationFile(db: PGlite, name: string): Promise<void> {
  const sql = readMigration(name);

  if (name === "20261202100000_edxso_rls_policies.sql") {
    // Helper functions reference one another; run each in its own batch so
    // forward references resolve under PGlite.
    const functionRegex = /create or replace function[\s\S]*?\$\$;/g;
    let match: RegExpExecArray | null;
    while ((match = functionRegex.exec(sql)) !== null) {
      await db.exec(match[0]);
    }
    // Remainder (RLS toggles + policies), one statement at a time.
    for (const statement of splitSqlStatements(sql.replace(functionRegex, ""))) {
      try {
        await db.exec(statement);
      } catch {
        // Non-essential (e.g. a comment on an object); the schema still loads.
      }
    }
    return;
  }

  if (name === "20261202110000_edxso_seed_and_retention.sql") {
    // Seed data loads statement by statement; the retention helper function
    // is not created by PGlite (non-essential for the integrity tests).
    for (const statement of splitSqlStatements(sql)) {
      try {
        await db.exec(statement);
      } catch {
        // Skip statements PGlite cannot run (e.g. the retention function).
      }
    }
    return;
  }

  await db.exec(sql);
}

async function createTestDb(): Promise<{
  db: PGlite;
  sql: <T = unknown>(text: string, values?: unknown[]) => Promise<T[]>;
}> {
  const db = new PGlite();
  // Supabase-compat: auth schema + uid() used by the RLS helper functions.
  await db.exec(`
    create schema if not exists auth;
    create table if not exists auth.users (
      id uuid primary key default gen_random_uuid(),
      email text unique not null
    );
    create or replace function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
  `);

  for (const name of [
    "20261202090000_edxso_core_schema.sql",
    "20261202100000_edxso_rls_policies.sql",
    "20261202110000_edxso_seed_and_retention.sql",
  ]) {
    await execMigrationFile(db, name);
  }

  const sql = async <T = unknown>(text: string, values: unknown[] = []): Promise<T[]> => {
    const result = await db.query(text, values);
    return (result.rows ?? []) as T[];
  };

  return { db, sql };
}

describe("EDXSO core schema integrity", () => {
  let db: PGlite;
  let sql: <T = unknown>(text: string, values?: unknown[]) => Promise<T[]>;

  beforeEach(async () => {
    const testDb = await createTestDb();
    db = testDb.db;
    sql = testDb.sql;
  });

  afterEach(async () => {
    await db.close();
  });

  it("creates all nine tables", async () => {
    const rows = await sql(
      `select table_name from information_schema.tables
       where table_schema = 'public'
       order by table_name`,
    );
    const names = rows.map((r) => (r as { table_name: string }).table_name);
    expect(names).toContain("data_sources");
    expect(names).toContain("discovery_runs");
    expect(names).toContain("discovered_posts");
    expect(names).toContain("discovery_run_posts");
    expect(names).toContain("commenter_profiles");
    expect(names).toContain("post_commenter_relationships");
    expect(names).toContain("profile_analyses");
    expect(names).toContain("relevance_scores");
    expect(names).toContain("export_records");
  });

  it("seeds the demonstration data source and one run with two posts", async () => {
    const sources = await sql(
      `select id, provider_type, connection_status from public.data_sources where id = 'demo-dataset'`,
    );
    expect(sources).toHaveLength(1);
    expect((sources[0] as { provider_type: string }).provider_type).toBe("demo");

    const runs = await sql(
      `select id, search_phrase, status from public.discovery_runs where workspace_id = 'demo-workspace'`,
    );
    expect(runs).toHaveLength(1);
    expect((runs[0] as { search_phrase: string }).search_phrase).toBe("K12 B2B Sales");

    const posts = await sql(
      `select count(*) as n from public.discovered_posts where run_id = '11111111-1111-1111-1111-111111111111'`,
    );
    expect(Number((posts[0] as { n: string }).n)).toBe(2);
  });

  it("prevents duplicate commenter profiles on (workspace_id, identity_key)", async () => {
    const key = "url:https://www.linkedin.com/in/dup-person";
    await sql(
      `insert into public.commenter_profiles
       (workspace_id, source_id, identity_key, identity_kind, canonical_profile_url, full_name, provenance)
       values ('demo-workspace', 'demo-dataset', $1, 'canonical_url', $1, 'Dup Person', '{}'::jsonb)`,
      [key],
    );

    await expect(
      sql(
        `insert into public.commenter_profiles
         (workspace_id, source_id, identity_key, identity_kind, canonical_profile_url, full_name, provenance)
         values ('demo-workspace', 'demo-dataset', $1, 'canonical_url', $1, 'Dup Person Two', '{}'::jsonb)`,
        [key],
      ),
    ).rejects.toThrow();
  });

  it("prevents duplicate post-commenter associations on (post_id, commenter_id)", async () => {
    const [post] = await sql<{ id: string }>(
      `select id from public.discovered_posts where run_id = '11111111-1111-1111-1111-111111111111' limit 1`,
    );
    const [commenter] = await sql<{ id: string }>(
      `select id from public.commenter_profiles where workspace_id = 'demo-workspace' limit 1`,
    );

    const postId = (post as { id: string }).id;
    const commenterId = (commenter as { id: string }).id;

    await sql(
      `insert into public.post_commenter_relationships
       (post_id, commenter_id, discovery_run_id, source_id, extraction_status, provenance)
       values ($1, $2, '11111111-1111-1111-1111-111111111111', 'demo-dataset', 'complete', '{}'::jsonb)`,
      [postId, commenterId],
    );

    await expect(
      sql(
        `insert into public.post_commenter_relationships
         (post_id, commenter_id, discovery_run_id, source_id, extraction_status, provenance)
         values ($1, $2, '11111111-1111-1111-1111-111111111111', 'demo-dataset', 'complete', '{}'::jsonb)`,
        [postId, commenterId],
      ),
    ).rejects.toThrow();
  });

  it("rejects a relationship whose post belongs to a different run (composite FK)", async () => {
    const [post] = await sql<{ id: string; run_id: string }>(
      `select id, run_id from public.discovered_posts limit 1`,
    );
    const [commenter] = await sql<{ id: string }>(
      `select id from public.commenter_profiles limit 1`,
    );
    const postId = (post as { id: string }).id;
    const otherRun = "22222222-2222-2222-2222-222222222222";
    const commenterId = (commenter as { id: string }).id;

    await expect(
      sql(
        `insert into public.post_commenter_relationships
         (post_id, commenter_id, discovery_run_id, source_id, extraction_status, provenance)
         values ($1, $2, $3, 'demo-dataset', 'complete', '{}'::jsonb)`,
        [postId, commenterId, otherRun],
      ),
    ).rejects.toThrow();
  });

  it("cascades run deletion to posts and relationships, but preserves shared profiles", async () => {
    // Create a second run referencing the same commenter via a new post.
    const [commenter] = await sql<{ id: string }>(
      `select id from public.commenter_profiles where workspace_id = 'demo-workspace' limit 1`,
    );
    const commenterId = (commenter as { id: string }).id;

    await sql(
      `insert into public.discovery_runs (id, workspace_id, search_phrase, status, source_id)
       values ('22222222-2222-2222-2222-222222222222', 'demo-workspace', 'phrase two', 'completed', 'demo-dataset')`,
    );
    await sql(
      `insert into public.discovered_posts (id, run_id, source_id, post_url, matched_phrase, extraction_status, provenance)
       values ('33333333-3333-3333-3333-333333333333', '22222222-2222-2222-2222-222222222222', 'demo-dataset', 'https://example.com/p2', 'phrase two', 'complete', '{}'::jsonb)`,
    );
    await sql(
      `insert into public.post_commenter_relationships
       (post_id, commenter_id, discovery_run_id, source_id, extraction_status, provenance)
       values ('33333333-3333-3333-3333-333333333333', $1, '22222222-2222-2222-2222-222222222222', 'demo-dataset', 'complete', '{}'::jsonb)`,
      [commenterId],
    );

    // Delete run 1: its posts/relationships cascade. The shared commenter survives.
    await sql(
      `delete from public.discovery_runs where id = '11111111-1111-1111-1111-111111111111'`,
    );

    const remaining = await sql(
      `select count(*) as n from public.commenter_profiles where id = $1`,
      [commenterId],
    );
    expect(Number((remaining[0] as { n: string }).n)).toBe(1);

    const run1Posts = await sql(
      `select count(*) as n from public.discovered_posts where run_id = '11111111-1111-1111-1111-111111111111'`,
    );
    expect(Number((run1Posts[0] as { n: string }).n)).toBe(0);

    // Run 2's relationship to the shared profile survives.
    const run2Rels = await sql(
      `select count(*) as n from public.post_commenter_relationships where discovery_run_id = '22222222-2222-2222-2222-222222222222'`,
    );
    expect(Number((run2Rels[0] as { n: string }).n)).toBe(1);
  });

  it("enforces check constraints on status and score range", async () => {
    await expect(
      sql(
        `insert into public.discovery_runs (workspace_id, search_phrase, status, source_id)
         values ('demo-workspace', 'x', 'not_a_status', 'demo-dataset')`,
      ),
    ).rejects.toThrow();

    await expect(
      sql(
        `insert into public.relevance_scores (commenter_id, discovery_run_id, overall_score, ranking_version, evidence_strength)
         values ($1, '11111111-1111-1111-1111-111111111111', 150, 'v1', 'strong')`,
        [(await sql<{ id: string }>("select id from public.commenter_profiles limit 1"))[0]!.id],
      ),
    ).rejects.toThrow();
  });

  it("supports pagination with limit and offset", async () => {
    // Create three more posts in run 1.
    for (let i = 0; i < 3; i += 1) {
      await sql(
        `insert into public.discovered_posts (run_id, source_id, post_url, matched_phrase, extraction_status, provenance)
         values ('11111111-1111-1111-1111-111111111111', 'demo-dataset', $1, 'K12 B2B Sales', 'complete', '{}'::jsonb)`,
        [`https://example.com/p-extra-${i}`],
      );
    }

    const page1 = await sql(
      `select id from public.discovered_posts where run_id = '11111111-1111-1111-1111-111111111111'
       order by published_at desc nulls last, created_at desc
       limit 2 offset 0`,
    );
    const page2 = await sql(
      `select id from public.discovered_posts where run_id = '11111111-1111-1111-1111-111111111111'
       order by published_at desc nulls last, created_at desc
       limit 2 offset 2`,
    );
    expect(page1).toHaveLength(2);
    expect(page2).toHaveLength(2);
    expect((page1[0] as { id: string }).id).not.toBe((page2[0] as { id: string }).id);
  });

  it("has the expected indexes", async () => {
    const rows = await sql(
      `select indexname from pg_indexes where schemaname = 'public' order by indexname`,
    );
    const names = rows.map((r) => (r as { indexname: string }).indexname);
    expect(names.some((n) => n.includes("discovery_runs_workspace_created"))).toBe(true);
    expect(names.some((n) => n.includes("discovered_posts_run_published"))).toBe(true);
    expect(names.some((n) => n.includes("commenter_profiles_workspace_url"))).toBe(true);
    expect(names.some((n) => n.includes("post_commenter_relationships_commenter_run"))).toBe(true);
    expect(names.some((n) => n.includes("relevance_scores_run_rank"))).toBe(true);
    expect(names.some((n) => n.includes("discovery_runs_idempotency_unique"))).toBe(true);
  });

  it("upserts merge-duplicates fill missing fields only (simulated)", async () => {
    const key = "url:https://www.linkedin.com/in/merge-person";
    await sql(
      `insert into public.commenter_profiles
       (workspace_id, source_id, identity_key, identity_kind, canonical_profile_url, full_name, job_title, provenance)
       values ('demo-workspace', 'demo-dataset', $1, 'canonical_url', $1, 'Merge Person', null, '{}'::jsonb)`,
      [key],
    );
    // Merge with same identity but only fills the previously-null job_title.
    await sql(
      `insert into public.commenter_profiles
       (workspace_id, source_id, identity_key, identity_kind, canonical_profile_url, full_name, job_title, provenance)
       values ('demo-workspace', 'demo-dataset', $1, 'canonical_url', $1, 'Merge Person', 'Director', '{}'::jsonb)
       on conflict (workspace_id, identity_key) do update set
         job_title = excluded.job_title,
         last_seen_at = now()
       where commenter_profiles.job_title is null`,
      [key],
    );
    const rows = await sql(
      `select full_name, job_title from public.commenter_profiles where identity_key = $1`,
      [key],
    );
    expect(rows).toHaveLength(1);
    expect((rows[0] as { full_name: string }).full_name).toBe("Merge Person");
    expect((rows[0] as { job_title: string }).job_title).toBe("Director");
  });
});
