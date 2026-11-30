-- ============================================================================
-- LUXURAA — READ-ONLY SUPABASE DATABASE INSPECTION SCRIPT (PHASE 1)
-- Run this in the Supabase SQL Editor (Project: exfclupjmrabqygkbllw)
-- BEFORE executing any migrations in supabase/migrations/.
-- This script performs READ-ONLY SELECT queries and modifies NOTHING.
-- ============================================================================

-- 1. Existing tables in public schema
SELECT table_schema, table_name, table_type
FROM information_schema.tables
WHERE table_schema = 'public'
ORDER BY table_name;

-- 2. Existing columns for all public tables
SELECT table_name, ordinal_position, column_name, data_type, udt_name, is_nullable, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- 3. Existing Supabase schema migrations (safe when supabase_migrations.schema_migrations does not exist)
WITH migration_table AS (
  SELECT
    to_regclass('supabase_migrations.schema_migrations') AS rel,
    EXISTS (
      SELECT 1
      FROM information_schema.columns
      WHERE table_schema = 'supabase_migrations'
        AND table_name = 'schema_migrations'
        AND column_name = 'name'
    ) AS has_name_col
),
rows_xml AS (
  SELECT
    rel,
    CASE
      WHEN rel IS NOT NULL AND has_name_col THEN
        query_to_xml(
          'SELECT version::text AS version, COALESCE(name::text, '''') AS name FROM supabase_migrations.schema_migrations ORDER BY version',
          false,
          false,
          ''
        )
      WHEN rel IS NOT NULL THEN
        query_to_xml(
          'SELECT version::text AS version, ''(no name column)''::text AS name FROM supabase_migrations.schema_migrations ORDER BY version',
          false,
          false,
          ''
        )
      ELSE NULL::xml
    END AS doc
  FROM migration_table
),
parsed AS (
  SELECT x.version, x.name
  FROM rows_xml r,
  LATERAL xmltable(
    '/table/row'
    PASSING r.doc
    COLUMNS
      version text PATH 'version',
      name text PATH 'name'
  ) AS x
  WHERE r.doc IS NOT NULL
)
SELECT
  COALESCE(p.version, 'N/A') AS version,
  COALESCE(
    NULLIF(p.name, ''),
    CASE
      WHEN mt.rel IS NULL THEN 'INFO: supabase_migrations.schema_migrations does not exist'
      WHEN p.version IS NOT NULL THEN '(unnamed migration)'
      ELSE 'INFO: supabase_migrations.schema_migrations exists (0 rows)'
    END
  ) AS migration_status
FROM migration_table mt
LEFT JOIN parsed p ON true
ORDER BY version;

-- 3b. Existing Luxuraa application migration ledger (if already created)
WITH app_mig_table AS (
  SELECT to_regclass('public.app_schema_migrations') AS rel
),
app_rows_xml AS (
  SELECT
    rel,
    CASE
      WHEN rel IS NOT NULL THEN
        query_to_xml(
          'SELECT version::text AS version, name::text AS name, applied_at::text AS applied_at FROM public.app_schema_migrations ORDER BY version',
          false,
          false,
          ''
        )
      ELSE NULL::xml
    END AS doc
  FROM app_mig_table
),
app_parsed AS (
  SELECT x.version, x.name, x.applied_at
  FROM app_rows_xml r,
  LATERAL xmltable(
    '/table/row'
    PASSING r.doc
    COLUMNS
      version text PATH 'version',
      name text PATH 'name',
      applied_at text PATH 'applied_at'
  ) AS x
  WHERE r.doc IS NOT NULL
)
SELECT
  COALESCE(p.version, 'N/A') AS version,
  COALESCE(
    NULLIF(p.name, ''),
    CASE
      WHEN amt.rel IS NULL THEN 'INFO: public.app_schema_migrations does not exist yet'
      ELSE 'INFO: public.app_schema_migrations exists (0 rows)'
    END
  ) AS app_migration_status,
  p.applied_at
FROM app_mig_table amt
LEFT JOIN app_parsed p ON true
ORDER BY version;

-- 4. Existing Row Level Security (RLS) status on public tables
SELECT schemaname, tablename, rowsecurity AS rls_enabled
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 5. Existing RLS policies in public and storage schemas
SELECT schemaname, tablename, policyname, permissive, roles, cmd, qual, with_check
FROM pg_policies
WHERE schemaname IN ('public', 'storage')
ORDER BY schemaname, tablename, policyname;

-- 6. Existing custom functions & triggers in public schema
SELECT p.proname AS function_name, pg_get_function_identity_arguments(p.oid) AS args
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
ORDER BY p.proname;

SELECT event_object_schema, event_object_table, trigger_name, event_manipulation, action_timing
FROM information_schema.triggers
WHERE event_object_schema IN ('public', 'auth')
ORDER BY event_object_schema, event_object_table, trigger_name;

-- 7. Existing indexes & constraints in public schema
SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

SELECT conrelid::regclass AS table_name, conname AS constraint_name, contype AS type
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY table_name, constraint_name;

-- 8. Existing Storage buckets
SELECT id, name, public, file_size_limit, allowed_mime_types, created_at
FROM storage.buckets
ORDER BY name;

-- 9. Existing Auth user count (metadata summary only — no passwords or tokens)
SELECT count(*) AS total_auth_users,
       count(*) FILTER (WHERE email_confirmed_at IS NOT NULL) AS confirmed_users
FROM auth.users;
