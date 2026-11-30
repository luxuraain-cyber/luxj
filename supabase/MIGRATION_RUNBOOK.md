# Luxuraa Database Migration Execution Runbook

Target Supabase Project: `exfclupjmrabqygkbllw`  
Database Currency: `INR` (`numeric(12,2)`)

> **Important:** Run every SQL file in the **Supabase SQL Editor** (or `psql` as the database owner) in the exact order below. Do not skip migrations or edit internal `supabase_migrations` tables manually. Validate first on a staging database before touching production.

---

## 1. Pre-Execution Inspection (Read-Only)

1. Open Supabase Dashboard → **SQL Editor** for project `exfclupjmrabqygkbllw`.
2. Run `supabase/inspect_existing_db.sql`.
   - Uses `to_regclass('supabase_migrations.schema_migrations')` and `to_regclass('public.app_schema_migrations')` so it succeeds cleanly even on projects where Supabase's migration schema/table does not exist.
3. Confirm:
   - No conflicting custom tables exist in `public`.
   - Supabase internal schemas (`auth`, `storage`, `realtime`) are intact.

---

## 2. Migration Execution Order

Each migration runs inside `BEGIN; ... COMMIT;`, verifies dependency preflights and schema compatibility, and records itself in `public.app_schema_migrations`.

1. **Migration 0001** — `supabase/migrations/202611220001_identity_and_access.sql`
   - Creates `public.app_schema_migrations`, `set_updated_at()` (with `SET search_path = public` and explicit `REVOKE ALL FROM PUBLIC, anon, authenticated`), `profiles` (with `is_active`), `user_roles`, `reseller_profiles`, `reseller_stores`, `supplier_profiles`, `supplier_documents`, and the `on_auth_user_created` trigger (`handle_new_auth_user()`).
2. **Migration 0002** — `supabase/migrations/202611220002_catalog_and_inventory.sql`
   - Creates `products` (no hardcoded category CHECK), `product_variants`, `supplier_products`, `product_images`, `inventory`, `inventory_movements`, `reseller_listings`, and `validate_reseller_listing_price()`.
3. **Migration 0003** — `supabase/migrations/202611220003_orders_finance_claims_admin.sql`
   - Creates `orders`, `supplier_settlements`, `order_items`, `payments`, `payment_webhook_events`, `payout_requests`, `commission_ledger`, `platform_ledger`, `shipments`, `damage_claims`, `audit_logs`, `platform_settings`, immutability & concurrency-locked ledger validation (`pg_advisory_xact_lock -> reseller_profiles -> payout_requests -> orders`), and `get_reseller_commission_summary(uuid)`.
4. **Migration 0004** — `supabase/migrations/202611220004_rls_views_and_storage.sql`
   - Creates scoped helper functions (`has_role`, `is_admin`, `is_fulfilment_staff`, `current_reseller_id`, `is_active_reseller`, `current_supplier_id`, `is_active_supplier`, `is_order_within_claim_window`, `can_user_upload_damage_claim`, etc.), `BEFORE UPDATE` admin-field protection triggers, enables RLS on all 26 core `public` tables, applies least-privilege policies (with `damage_claims_customer_insert` requiring `is_order_within_claim_window(order_id)` and `can_user_upload_damage_claim()` failing closed when `claim_window_ends_at` and `delivered_at` are both `NULL` while preserving uploads for existing `'open'`/`'under_review'` claims), creates sanitized views & RPCs, and configures all 6 Storage buckets (`product-images`, `product-images-staging`, `store-assets`, `supplier-documents`, `damage-claims`, `payment-proofs`) + policies.
5. **Migration 0005** — `supabase/migrations/202611230005_product_taxonomy.sql`
   - Creates normalized, Admin-managed taxonomy tables (`product_categories`, `product_subcategories`, `product_design_names`, `product_attributes`, `product_attribute_values`, `product_attribute_category_scopes`, `product_attribute_assignments`, `product_variant_options`, `product_variant_values`, `product_variant_value_links`, `product_tags`, `product_tag_assignments`) with **zero hardcoded seed categories, design names, or tags**.
   - Extends `products` (`category_id`, `subcategory_id`, `design_name_id` with composite subcategory check) and `product_variants` (`combination_signature` + `sync_variant_combination_signature()` handling `INSERT`, cross-variant `UPDATE` moves on both `OLD.variant_id` and `NEW.variant_id`, and `DELETE` + duplicate variant combination guard), updates sanitized views (`public_catalog_view`, `public_product_variants_view`, `reseller_catalog_view`, `reseller_product_variants_view`), and enables RLS on all 12 new tables.

---

## 3. Post-Migration Verification

1. **Read-Only Structural & Privilege Verification:**
   - Run `supabase/verify_migrations_readonly.sql`.
   - Confirm `public.app_schema_migrations` shows versions `202611220001` through `202611230005`.
   - Confirm all 38 tables have `table_exists = true` and `rls_enabled = true`.
   - Confirm `products_category_check` returns 0 rows.
   - Confirm all 31 functions in Section 4 (audited via `pg_proc.proacl` / `aclexplode`, checking `proacl IS NULL` default ACLs and `grantee = 0` `PUBLIC` grants) have explicit `search_path = public`, `public_can_execute = false`, and internal trigger functions revoke `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`.
   - Confirm `validate_commission_ledger_entry` reports `has_advisory_xact_lock = true` and `has_payout_row_lock = true`, and all 6 Storage buckets match expected `public` flags.
2. **Transactional Security Test Matrix:**
   - Run `supabase/rls_verification_tests.sql`.
   - Confirm the final output is `ALL_LUXURAA_SECURITY_ASSERTIONS_PASSED` (executes inside `BEGIN; ... ROLLBACK;` so zero test rows persist).
3. **Tests Requiring a Real Staging Database Before Production Go-Live:**
   - **Two-Session Concurrency Test:** Run the two-session `psql` test documented at the bottom of `supabase/rls_verification_tests.sql` against a staging branch to verify live blocking on `pg_advisory_xact_lock` and `Insufficient available balance` rejection.
   - **Real Migration Execution + Verification:** Execute `inspect_existing_db.sql`, `0001`–`0005`, `verify_migrations_readonly.sql`, and `rls_verification_tests.sql` against an actual Postgres/Supabase staging instance to confirm runtime SQL behavior under Supabase's exact `auth` and `storage` extension versions.
   - **Storage Gateway Upload/Download Tests:** Verify `file_size_limit`, `allowed_mime_types`, and short-lived signed URLs for private buckets (`product-images-staging`, `supplier-documents`, `damage-claims`, `payment-proofs`) via `@supabase/supabase-js`.
   - **Auth, Bootstrap & Payment Webhook E2E:** Verify Auth email signup triggering `handle_new_auth_user()`, `/api/auth/bootstrap-admin` for `luxuraain@gmail.com`, and Razorpay/Cashfree webhook idempotency via `payment_webhook_events`.

---

## 4. Environment Variables & Initial Super Admin Bootstrap

1. Set these environment variables in AI Studio / deployment:
   - **Frontend (Public/Client):**
     - `VITE_SUPABASE_URL=https://exfclupjmrabqygkbllw.supabase.co`
     - `VITE_SUPABASE_ANON_KEY=<Supabase anon key>`
   - **Server-Only (Private — never prefix with `VITE_`):**
     - `SUPABASE_URL=https://exfclupjmrabqygkbllw.supabase.co`
     - `SUPABASE_SERVICE_ROLE_KEY=<Supabase service role key>`
     - `ADMIN_BOOTSTRAP_EMAIL=luxuraain@gmail.com`
2. Sign up in the app using `luxuraain@gmail.com`, confirm email if enabled in Supabase Auth, open the Account modal, and click **Verify & Claim Owner Admin** (`POST /api/auth/bootstrap-admin`).

---

## 5. Failure & Rollback Guidance

- Because each migration file is wrapped in `BEGIN; ... COMMIT;`, any SQL error inside a migration automatically rolls back that file cleanly without leaving partial objects.
- Never run `DROP SCHEMA public` or modify `auth.*` / `storage.*` / `supabase_migrations.*` system schemas.
- If a pre-existing table causes the compatibility check at the end of a migration to raise an exception, inspect the conflicting table with `supabase/inspect_existing_db.sql` before re-running.
