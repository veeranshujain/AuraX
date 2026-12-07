# AuraX Deployment Instructions (No Secrets Included)

## 1. Pre-Checks (Read-Only Audits Before Applying Migrations)

### A. Inspect All Effective `storage.objects` Policies & Bucket Privacy
Run this read-only query in **Supabase Dashboard -> SQL Editor** before deployment to review all pre-existing permissive or restrictive policies on `storage.objects` and verify `aurax-deliverables` bucket configuration:

```sql
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_policies
WHERE schemaname = 'storage'
  AND tablename = 'objects'
ORDER BY permissive DESC, policyname ASC;

SELECT id, name, public, file_size_limit
FROM storage.buckets
WHERE id = 'aurax-deliverables';
```

Verify:
- `aurax-deliverables` has `public = false` and `file_size_limit = 52428800`.
- `aurax_deliverables_restrict_to_admin` appears with `permissive = 'RESTRICTIVE'`, `cmd = 'ALL'`, `roles = '{public}'`, blocking any non-admin access to `bucket_id = 'aurax-deliverables'` even if any pre-existing permissive `storage.objects` policy exists, without affecting other buckets.

### B. Non-Destructive Review Duplicate Check
Before applying `20261204000002_private_storage_and_security_hardening.sql`, if `public.product_reviews` already contains legacy customer reviews, check whether any customer has multiple non-curated reviews on the same product:

```sql
SELECT product_id, customer_id, COUNT(*) AS review_count
FROM public.product_reviews
WHERE customer_id IS NOT NULL
  AND is_admin_curated = FALSE
GROUP BY product_id, customer_id
HAVING COUNT(*) > 1;
```

- If zero rows are returned, proceed directly.
- If duplicate rows exist, the migration aborts safely without deleting any row and lists the affected `(product_id, customer_id)` pairs so you can inspect and resolve them manually before re-running.

### C. Post-Migration Read-Only Privilege, `public.is_admin()`, & `SECURITY DEFINER` Audit
After running migrations (and before applying `20261207000001_security_and_support_rate_limit.sql`), inspect `public.is_admin()`, `SECURITY DEFINER` search paths, `sync_my_customer_profile()` execute grants, and `customer_profiles` column grants:

```sql
SELECT pg_get_functiondef('public.is_admin()'::regprocedure) AS is_admin_definition;

SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS security_definer,
  p.proconfig AS config
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef = TRUE
ORDER BY p.proname;

SELECT
  has_function_privilege('anon', 'public.sync_my_customer_profile()', 'EXECUTE') AS anon_can_exec,
  has_function_privilege('authenticated', 'public.sync_my_customer_profile()', 'EXECUTE') AS auth_can_exec,
  has_function_privilege('authenticated', 'public.aurax_admin_decide_order_payment(text,text,text,text,text,jsonb)', 'EXECUTE') AS auth_can_exec_decide_payment,
  has_function_privilege('service_role', 'public.aurax_admin_decide_order_payment(text,text,text,text,text,jsonb)', 'EXECUTE') AS service_can_exec_decide_payment;

SELECT grantee, privilege_type, column_name
FROM information_schema.column_privileges
WHERE table_schema = 'public'
  AND table_name = 'customer_profiles'
  AND grantee IN ('anon', 'authenticated')
ORDER BY grantee, privilege_type, column_name;
```

## 2. Run Supabase SQL Migrations in Order
Execute the following SQL files in **Supabase Dashboard -> SQL Editor** (or `supabase db push`):
1. `supabase/migrations/20261203000001_toropay_orders_and_deliverables.sql` (skip if already applied previously)
2. `supabase/migrations/20261204000001_customer_profiles_and_reviews.sql`
3. `supabase/migrations/20261204000002_private_storage_and_security_hardening.sql`
4. `supabase/migrations/20261205000001_truthful_login_and_restrictive_storage.sql`
5. `supabase/migrations/20261206000001_chapters_cashback_messages.sql`
6. `supabase/migrations/20261206000002_reviews_unlocks_assistance_chapters.sql`
7. `supabase/migrations/20261207000001_security_and_support_rate_limit.sql`
8. `supabase/migrations/20261207000002_consolidated_recovery_and_support_fields.sql` (idempotent consolidated recovery + optional `support_requests.product_id`/`order_id` columns + `displayReviewCount` in `get_storefront_product_reviews`)

### Future SQL-Only Recovery & Diagnostics
- Read-only health check: run `supabase/sql/aurax_diagnostic_readonly.sql` in **Supabase Dashboard -> SQL Editor** to verify tables, columns, indexes, RLS policies, grants, `aurax-deliverables` privacy, H1 authorization, and `INVALID_RATE_LIMIT` validation without modifying data.
- Safe re-runnable repair: run `supabase/sql/aurax_safe_repair.sql` to non-destructively repair missing schema columns/indexes, backfill `customer_library` entries for already-paid orders, and re-enforce RLS/grants/RPCs. Note: SQL-only recovery repairs database objects only; frontend UI and Edge Function fixes require deploying the updated frontend build and Edge Functions.

These migrations configure:
- Private `aurax-deliverables` bucket (`public = false`, 50 MB limit), admin-only permissive policies, and a bucket-specific `AS RESTRICTIVE FOR ALL` policy (`aurax_deliverables_restrict_to_admin`) on `storage.objects` so non-admins cannot bypass bucket restrictions via legacy permissive policies, while preserving `service_role` signed-URL downloads and keeping other buckets unaffected.
- Column-level and trigger-enforced immutability on `customer_profiles` (`full_name` only for customers; protected fields synced server-side).
- Zero-parameter `public.sync_my_customer_profile()` (dropping legacy `(BOOLEAN)` overload) that derives login events strictly from `auth.users.last_sign_in_at > customer_profiles.last_login_at` so repeated calls never inflate `login_count`.
- Immutable `customer_id`, `product_id`, `is_admin_curated`, and `created_at` enforcement on customer `product_reviews` updates, plus unique customer-per-product review index `uidx_product_reviews_one_per_customer`.
- Hardened transactional `aurax_admin_decide_order_payment` RPC (removing the `SECURITY DEFINER` `current_user` bypass, locking `search_path = public, auth, pg_temp`, enforcing `service_role` or verified `authenticated` `auth.uid()` + `public.is_admin() IS TRUE`, preserving `service_role`-only grants).
- Chapter management & per-chapter protected downloads (`product_chapters`, defaulting to `visible_before_purchase = 2`), cashback coupons & redemption ledger (`cashback_coupons`, `order_cashback_redemptions`), private admin-to-customer inbox (`customer_messages` + `mark_my_message_read`), per-product review visibility settings (`product_review_settings`) and per-customer manual review unlocks (`customer_review_unlocks`), persisted customer assistance requests (`support_requests` with optional nullable `product_id` and `order_id`), and hashed support-request rate limiting (`support_request_rate_limits` + `aurax_consume_support_rate_limit`).

## 3. Configure Supabase Edge Function Secrets & Deploy Functions
Ensure the standard Supabase project secrets are active in your project (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) and optionally set:
- `ALLOWED_ORIGINS` (comma-separated) if deploying to additional custom frontend domains.
- `RATE_LIMIT_SALT` (random server secret) for domain-separated SHA-256 hashing of normalized support-request identifiers.
- IP rate limiting in `product-deliverable` stays **disabled** by default and never trusts client-controlled `X-Forwarded-For` headers; only enable IP bucketing if you place a verified proxy in front of the function and configure `TRUSTED_PROXY_HEADER_ENABLED="true"`, `TRUSTED_PROXY_SECRET`, and `TRUSTED_PROXY_IP_HEADER`.

Deploy all 3 Edge Functions:
```bash
supabase functions deploy create-order --project-ref odxxcrskheqhafmsofey --no-verify-jwt
supabase functions deploy admin-orders --project-ref odxxcrskheqhafmsofey --no-verify-jwt
supabase functions deploy product-deliverable --project-ref odxxcrskheqhafmsofey --no-verify-jwt
```

## 4. Configure ToroPay Payment Links & Build Frontend
1. Verify frontend environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`) match `.env.example` — never place service-role secrets in client env vars.
2. Build frontend: `npm run build` and deploy to your hosting target (Vercel `main` branch).
3. Sign in to **Admin Console -> Products** and add each edition's verified `https://` ToroPay Fixed Payment Link + private PDF/ZIP deliverable upload before enabling purchases.
4. Verify live end-to-end flows after deploying migrations + functions: signed-in login without HTTP 500s, real `.zip` binary downloads (keeping `License (.txt)` separate), WhatsApp sharing (`?product=<id>`), and per-product rating display above covers.

