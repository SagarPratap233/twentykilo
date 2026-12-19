// Test-only: runs every migration in supabase/migrations against real Postgres (PGlite, in-process),
// on top of a small stand-in for the parts of Supabase the migrations rely on.
import { PGlite } from '@electric-sql/pglite'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const MIGRATIONS_DIR = join(process.cwd(), 'supabase', 'migrations')

// Just enough of Supabase: auth.users, auth.uid() from the JWT claim, the API roles, storage and cron
const SUPABASE_STUB = `
create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
grant usage on schema public to anon, authenticated, service_role;
grant usage on schema auth to anon, authenticated, service_role;
grant all on all tables in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean default false, file_size_limit bigint, allowed_mime_types text[]);
create table storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text not null,
  owner uuid,
  created_at timestamptz default now()
);
create function storage.foldername(name text) returns text[] language sql immutable as
  $$ select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1) - 1] $$;
alter table storage.objects enable row level security;
grant usage on schema storage to authenticated, anon;
grant select, insert, update, delete on storage.objects to authenticated;

create schema cron;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as
  $$ insert into cron.job values (job_name, schedule, command)
     on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command;
     select 1::bigint $$;
create function cron.unschedule(job_name text) returns boolean language sql as
  $$ delete from cron.job where jobname = job_name; select true $$;
create schema net;
create function net.http_post(url text, body jsonb default '{}', headers jsonb default '{}') returns bigint
  language sql as $$ select 1::bigint $$;
create schema vault;
create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
`

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d+_.+\.sql$/.test(f))
    .sort()
}

// Strips statements PGlite can't run but Supabase handles (extensions it already has)
function forPglite(sql: string): string {
  return sql.replace(/^\s*create extension[^;]*;/gim, '-- (extension provided by Supabase)')
}

export async function createDb(upTo?: string): Promise<PGlite> {
  const db = new PGlite()
  await db.exec(SUPABASE_STUB)
  for (const file of migrationFiles()) {
    if (upTo && file > upTo) break
    try {
      await db.exec(forPglite(readFileSync(join(MIGRATIONS_DIR, file), 'utf8')))
    } catch (err) {
      throw new Error(`Migration ${file} failed: ${(err as Error).message}`)
    }
  }
  return db
}

let inviteCounter = 0

// Signs a user up the way the app does: with a fresh invite code and an adult date of birth (override via meta)
export async function addUser(db: PGlite, id: string, meta: Record<string, unknown> = {}): Promise<void> {
  const hasInvites = (await db.query(`select to_regclass('public.invites') as t`)).rows[0] as { t: string | null }
  let fullMeta = meta
  if (hasInvites.t && !('invite_code' in meta)) {
    const code = `TEST-${String(++inviteCounter).padStart(4, '0')}`
    await db.query('insert into public.invites (code) values ($1)', [code])
    fullMeta = { invite_code: code, date_of_birth: '1990-01-01', ...meta }
  }
  await db.query('insert into auth.users (id, email, raw_user_meta_data) values ($1, $2, $3)', [id, `${id.slice(0, 8)}@test.local`, fullMeta])
}

type Runner = { query: <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]> }

// Runs fn as a signed-in user, the way PostgREST does: role authenticated + JWT claim
export async function asUser<R>(db: PGlite, userId: string | null, fn: (q: Runner) => Promise<R>): Promise<R> {
  return db.transaction(async (tx) => {
    await tx.exec(userId ? 'set local role authenticated' : 'set local role anon')
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [userId ?? ''])
    return fn({ query: async <T,>(sql: string, params?: unknown[]) => (await tx.query<T>(sql, params)).rows })
  })
}

// Every table in public that has RLS switched off: should always be empty
export async function tablesWithoutRls(db: PGlite): Promise<string[]> {
  const { rows } = await db.query<{ relname: string }>(
    `select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity order by 1`,
  )
  return rows.map((r) => r.relname)
}
