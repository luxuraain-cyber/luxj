# Luxuraa Database Security Test Matrix

This document maps the access rules enforced by migrations `0001`–`0005` directly to the assertions executed in `supabase/rls_verification_tests.sql` and the read-only structural audit in `supabase/verify_migrations_readonly.sql`. No coverage claim is made below unless an explicit test or assertion is implemented in those scripts.

## 1. Table, View & RPC Security Matrix

| Resource / Function | `anon` | `customer` | `reseller` (active / pending) | `supplier` (active / pending) | `fulfilment_staff` | `admin` |
|---|---|---|---|---|---|---|
| `public_catalog_view` | `SELECT` approved published only (`SEC-TEST-001` visible, `SEC-PEND-002` hidden) | Approved published only | Approved published only | Approved published only | Approved published only | Approved published only |
| `reseller_catalog_view` | **Denied** (`insufficient_privilege`) | **0 rows** | Active: `SELECT` approved published / Pending: **0 rows** | Blocked via `is_active_reseller()` | Blocked via `is_active_reseller()` | Allowed |
| `products` (raw table) | **Denied** (`insufficient_privilege`) | Blocked by `products_select` | Blocked by `products_select` | Active: own / Pending: **INSERT denied** | Read via policy | Full CRUD |
| `product_categories`, `subcategories`, `design_names`, `attributes`, `variant_options`, `tags` | Read active only | **INSERT denied** | Read active only; admin-only writes | **INSERT denied** | Read active only | Full CRUD + mismatched FK rejected |
| `product_variant_value_links` & `product_variants.combination_signature` | Read approved only | Read approved only | Read approved only | Own unapproved only | Read | Synced on `INSERT`, `UPDATE` move (`OLD` + `NEW`), `DELETE` link, `DELETE` last link (`NULL`), duplicates fail `unique_violation` |
| `supplier_profiles` & `supplier_products` | **Denied** | Blocked by RLS | **0 rows** | Cross-supplier **0 rows** (`verification_status` UPDATE blocked) | **0 rows** on `supplier_products` | Full CRUD |
| `inventory` & `inventory_movements` | **Denied** | **0 rows** | **0 rows** | Blocked by policy | Allowed (central stock) | Full CRUD |
| `reseller_profiles` & `reseller_stores` | **Denied** on `reseller_profiles` | Own N/A | Cross-reseller profile **0 rows**; `approval_status` & `custom_domain_status='verified'` blocked; pending `is_live=true` blocked | **0 rows** on `reseller_profiles` | Live stores only | Full CRUD |
| `reseller_listings` | Live stores only | Live stores only | Active: `< reseller_base_price` rejected / Pending: **INSERT denied** | Live stores only | Live stores only | Full CRUD |
| `orders` & `order_items` (raw tables) | **Denied** | **0 rows** | **0 rows** | **0 rows** | Blocked by strict policy | Full CRUD + payment regression (`captured -> pending`) blocked |
| `get_my_customer_orders()` & `get_my_customer_order_items(uuid)` | Restricted | Own 7 orders only; Cust2 `order_id` **Denied** | Restricted to caller | Restricted to caller | Restricted to caller | Allowed |
| `get_my_reseller_orders()` | Restricted | Restricted | Own orders only | Restricted | Restricted | Allowed |
| `get_my_supplier_order_lines()` | Restricted | Restricted | Restricted | Own lines only (**0 rows** for Sup2 on Sup1 SKU) | Restricted | Allowed |
| `get_fulfilment_queue()` | Restricted | Restricted | Restricted | Restricted | All 8 captured test orders (no wholesale/margins) | Allowed |
| `get_reseller_commission_summary(uuid)` | Restricted | Restricted | Own `reseller_id` only (`200.00`); Reseller 2 UUID **Denied** | Restricted | Restricted | Any `reseller_id` (`700.00`) |
| `commission_ledger` / `platform_ledger` | Restricted | Blocked | Own read-only | Blocked | **0 rows** | Append-only (`UPDATE` & `DELETE` raise exception); duplicate unlock & over-balance reservation rejected |
| `payments` & `payment_webhook_events` | **Denied** | Admin-only | Admin-only | Admin-only | Admin-only | Full CRUD |
| `platform_settings` (raw table) | **Denied** | Admin-only | Admin-only | Admin-only | Admin-only | Allowed (INR defaults) |
| `damage_claims` & `is_order_within_claim_window(uuid)` | **Denied** | Valid window `INSERT` ok; `NULL` expiry + `NULL` `delivered_at` **Denied**; expired + open claim new row **Denied** | Customer-owned orders only | Customer-owned orders only | Customer-owned orders only | Full CRUD |
| `has_role(uuid, text)` | **Denied** (`insufficient_privilege`) | Cross-user probe (`admin` UUID) returns `false` | Own/admin scoped | Own/admin scoped | Own/admin scoped | Any UUID |

---

## 2. Complete Storage Bucket Matrix (`SELECT`, `INSERT`, `UPDATE`, `DELETE`)

Every cell below corresponds directly to explicit assertions inside `supabase/rls_verification_tests.sql` across all six buckets.

| Bucket (`public` flag) | `anon` | `customer` | `reseller` (active / pending) | `supplier` (active / pending) | `fulfilment_staff` | `admin` |
|---|---|---|---|---|---|---|
| `product-images` (`public = true`) | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Allowed**<br>`UPDATE` **Allowed**<br>`DELETE` **Allowed** |
| `product-images-staging` (`public = false`) | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | Active own `<sup_id>/`: `SELECT`/`INSERT`/`UPDATE`/`DELETE` **Allowed**<br>Cross-supplier (`sup1`) + move hijack: `SELECT` **0 rows**, `INSERT`/`UPDATE`/`DELETE` **Denied**<br>Pending: `SELECT` **0 rows**, `INSERT`/`UPDATE`/`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Allowed**<br>`UPDATE` **Allowed**<br>`DELETE` **Allowed** |
| `store-assets` (`public = true`) | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | Active own `<res_id>/`: `SELECT`/`INSERT`/`UPDATE`/`DELETE` **Allowed**<br>Cross-reseller (`res2`) + move hijack: `INSERT`/`UPDATE`/`DELETE` **Denied**<br>Pending: `INSERT`/`UPDATE`/`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Allowed**<br>`UPDATE` **Allowed**<br>`DELETE` **Allowed** |
| `supplier-documents` (`public = false`) | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | Active & Pending own `<sup_id>/`: `SELECT` & `INSERT` **Allowed**, `UPDATE` & `DELETE` **Denied**<br>Cross-supplier (`sup1`): `SELECT` **0 rows**, `INSERT` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Allowed**<br>`UPDATE` **Allowed**<br>`DELETE` **Allowed** |
| `damage-claims` (`public = false`) | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | Own `<uid>/<delivered_order_id>/`:<br>`SELECT` **Allowed** (cross-customer **0 rows**)<br>`INSERT` **Allowed** (explicit active window, `delivered_at + claim_window_hours` active fallback, OR expired window with existing `'open'` claim)<br>`INSERT` **Denied** (`NULL` expiry + `NULL` `delivered_at`, expired fallback `> 48h`, expired + `'rejected'` claim, in-transit order, non-UUID path, cross-customer `<cust2_uid>/`)<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Allowed**<br>`UPDATE` **Allowed**<br>`DELETE` **Allowed** |
| `payment-proofs` (`public = false`) | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **0 rows**<br>`INSERT` **Denied**<br>`UPDATE` **Denied**<br>`DELETE` **Denied** | `SELECT` **Allowed**<br>`INSERT` **Allowed**<br>`UPDATE` **Allowed**<br>`DELETE` **Allowed** |

---

## 3. Verification Scope & Non-Claimed Runtime Tests

`supabase/rls_verification_tests.sql` runs inside a single transaction (`BEGIN; ... ROLLBACK;`) in SQL and leaves **zero persistent records**. The following items are verified structurally or documented, and still require execution on a real non-production **staging Supabase project** before production launch:

1. **Multi-session `pg_advisory_xact_lock` contention**: Simultaneous two-connection blocking/unblocking on `validate_commission_ledger_entry()` (documented at the bottom of `supabase/rls_verification_tests.sql`).
2. **Supabase Storage HTTP API enforcement**: Signed URL generation, MIME-type rejection (`allowed_mime_types`), and `file_size_limit` enforcement via the Storage REST gateway.
3. **End-to-end Auth + Express API flows**: Real Supabase Auth signup/confirmation triggering `handle_new_auth_user()`, `/api/auth/bootstrap-admin` verification, and Razorpay/Cashfree webhook signature verification against staging keys.
