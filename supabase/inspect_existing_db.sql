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

-- 3. Existing Supabase schema migrations (if any)
SELECT version, name
FROM supabase_migrations.schema_migrations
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
