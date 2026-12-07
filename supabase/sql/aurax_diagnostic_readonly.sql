-- AuraX Read-Only Database Diagnostic Script
-- 100% READ-ONLY: executes SELECT checks only and makes zero modifications.
-- Run in Supabase Dashboard -> SQL Editor to inspect live schema, security, storage, and data health.

-- 1. Verify required tables exist and have Row-Level Security (RLS) enabled
WITH expected_tables(table_name) AS (
  VALUES
    ('admin_users'),
    ('aurax_cms_state'),
    ('orders'),
    ('order_items'),
    ('customer_library'),
    ('order_audit_logs'),
    ('toropay_webhook_events'),
    ('product_deliverables'),
    ('customer_profiles'),
    ('product_reviews'),
    ('product_review_settings'),
    ('customer_review_unlocks'),
    ('product_chapters'),
    ('cashback_coupons'),
    ('order_cashback_redemptions'),
    ('customer_messages'),
    ('support_requests'),
    ('support_request_rate_limits')
)
SELECT
  e.table_name,
  (c.oid IS NOT NULL) AS table_exists,
  COALESCE(c.relrowsecurity, FALSE) AS rls_enabled,
  COALESCE(c.relforcerowsecurity, FALSE) AS rls_forced
FROM expected_tables e
LEFT JOIN pg_class c
  ON c.relname = e.table_name
  AND c.relnamespace = 'public'::regnamespace
  AND c.relkind = 'r'
ORDER BY e.table_name;

-- 2. Verify required columns on upgraded tables (reviews, chapters, deliverables, support_requests)
WITH expected_columns(table_name, column_name) AS (
  VALUES
    ('product_deliverables', 'file_name'),
    ('product_deliverables', 'mime_type'),
    ('product_deliverables', 'storage_bucket'),
    ('product_deliverables', 'storage_path'),
    ('product_deliverables', 'file_size_bytes'),
    ('product_reviews', 'sort_order'),
    ('product_reviews', 'is_admin_curated'),
    ('product_chapters', 'visible_before_purchase'),
    ('support_requests', 'ticket_code'),
    ('support_requests', 'product_id'),
    ('support_requests', 'order_id'),
    ('support_requests', 'admin_reply'),
    ('support_requests', 'customer_read_at'),
    ('product_review_settings', 'visible_review_count'),
    ('product_review_settings', 'display_review_count'),
    ('product_review_settings', 'display_rating')
)
SELECT
  e.table_name,
  e.column_name,
  (ic.column_name IS NOT NULL) AS column_exists,
  ic.data_type,
  ic.is_nullable,
  ic.column_default
FROM expected_columns e
LEFT JOIN information_schema.columns ic
  ON ic.table_schema = 'public'
  AND ic.table_name = e.table_name
  AND ic.column_name = e.column_name
ORDER BY e.table_name, e.column_name;

-- 3. Verify key indexes and discount constraint
SELECT
  schemaname,
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND indexname IN (
    'uidx_product_reviews_one_per_customer',
    'idx_product_reviews_product_sort',
    'uidx_cashback_coupons_code_upper',
    'idx_support_requests_product_id',
    'idx_support_requests_order_id',
    'idx_support_request_rate_limits_window'
  )
ORDER BY tablename, indexname;

SELECT
  conname,
  pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE conrelid = 'public.order_items'::regclass
  AND contype = 'c';

-- 4. Verify private Storage bucket & storage.objects policies
SELECT
  id,
  name,
  public AS is_public_should_be_false,
  file_size_limit AS limit_bytes_should_be_52428800
FROM storage.buckets
WHERE id = 'aurax-deliverables';

SELECT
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

-- 5. Security Audit: RPC search_path, H1 current_user absence, INVALID_RATE_LIMIT, and EXECUTE privileges
SELECT
  p.proname AS function_name,
  pg_get_function_identity_arguments(p.oid) AS args,
  p.prosecdef AS is_security_definer,
  p.proconfig AS config,
  (p.proname = 'aurax_admin_decide_order_payment' AND pg_get_functiondef(p.oid) NOT ILIKE '%current_user%') AS h1_no_current_user_ok,
  (p.proname = 'aurax_consume_support_rate_limit' AND pg_get_functiondef(p.oid) ILIKE '%INVALID_RATE_LIMIT%') AS rate_limit_strict_validation_ok
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'is_admin',
    'sync_my_customer_profile',
    'get_storefront_product_reviews',
    'mark_my_message_read',
    'mark_my_support_reply_read',
    'aurax_admin_decide_order_payment',
    'aurax_consume_support_rate_limit'
  )
ORDER BY p.proname, args;

SELECT
  'aurax_admin_decide_order_payment' AS target,
  has_function_privilege('anon', 'public.aurax_admin_decide_order_payment(text,text,text,text,text,jsonb)', 'EXECUTE') AS anon_exec_should_be_false,
  has_function_privilege('authenticated', 'public.aurax_admin_decide_order_payment(text,text,text,text,text,jsonb)', 'EXECUTE') AS auth_exec_should_be_false,
  has_function_privilege('service_role', 'public.aurax_admin_decide_order_payment(text,text,text,text,text,jsonb)', 'EXECUTE') AS service_exec_should_be_true
UNION ALL
SELECT
  'aurax_consume_support_rate_limit' AS target,
  has_function_privilege('anon', 'public.aurax_consume_support_rate_limit(jsonb,integer,integer)', 'EXECUTE') AS anon_exec_should_be_false,
  has_function_privilege('authenticated', 'public.aurax_consume_support_rate_limit(jsonb,integer,integer)', 'EXECUTE') AS auth_exec_should_be_false,
  has_function_privilege('service_role', 'public.aurax_consume_support_rate_limit(jsonb,integer,integer)', 'EXECUTE') AS service_exec_should_be_true;

-- Confirm anon cannot SELECT sensitive tables directly
SELECT
  t.table_name,
  has_table_privilege('anon', format('public.%I', t.table_name), 'SELECT') AS anon_select_should_be_false
FROM (
  VALUES
    ('orders'),
    ('order_items'),
    ('customer_library'),
    ('product_deliverables'),
    ('product_reviews'),
    ('product_review_settings'),
    ('customer_review_unlocks'),
    ('product_chapters'),
    ('cashback_coupons'),
    ('order_cashback_redemptions'),
    ('customer_messages'),
    ('support_requests'),
    ('support_request_rate_limits')
) AS t(table_name)
ORDER BY t.table_name;

-- 6. Non-destructive Data Integrity Health Checks
SELECT 'deliverables_with_filename_missing_storage_path' AS check_name, COUNT(*) AS issue_count
FROM public.product_deliverables
WHERE file_name IS NOT NULL
  AND (storage_path IS NULL OR trim(storage_path) = '')
  AND (file_data_url IS NULL OR trim(file_data_url) = '')
UNION ALL
SELECT 'paid_orders_missing_customer_library_entries', COUNT(*)
FROM public.orders o
JOIN public.order_items oi ON oi.order_id = o.id
LEFT JOIN public.customer_library cl ON cl.order_id = oi.order_id AND cl.product_id = oi.product_id
WHERE o.payment_status = 'paid'
  AND cl.id IS NULL
UNION ALL
SELECT 'duplicate_non_curated_customer_reviews', COUNT(*)
FROM (
  SELECT product_id, customer_id
  FROM public.product_reviews
  WHERE customer_id IS NOT NULL AND is_admin_curated = FALSE
  GROUP BY product_id, customer_id
  HAVING COUNT(*) > 1
) dup_reviews
UNION ALL
SELECT 'reviews_with_negative_sort_order', COUNT(*)
FROM public.product_reviews
WHERE sort_order IS NULL OR sort_order < 0
UNION ALL
SELECT 'chapters_visible_count_out_of_range', COUNT(*)
FROM public.product_chapters
WHERE visible_before_purchase < 0 OR visible_before_purchase > 500
UNION ALL
SELECT 'support_requests_without_ticket_code', COUNT(*)
FROM public.support_requests
WHERE ticket_code IS NULL OR trim(ticket_code) = '';
