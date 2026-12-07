-- AuraX Safe, Re-Runnable SQL Repair Script
-- Strictly non-destructive: NEVER deletes orders, reviews, deliverables, CMS state, or admin users,
-- and NEVER alters public.is_admin() or drops tables.
--
-- Scope note (SQL-only boundary):
-- Run this in Supabase Dashboard -> SQL Editor to repair database schema gaps, constraints,
-- missing customer_library entitlements for already-paid orders, private storage policies,
-- RLS policies, least-privilege grants, and latest hardened RPC definitions.
-- Frontend UI fixes and Edge Function route updates still require deploying the app + Edge Functions.

-- ============================================================================
-- 1. Ensure Required Additive Columns & Indexes Exist
-- ============================================================================
ALTER TABLE public.product_deliverables
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;

ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_sort
  ON public.product_reviews (product_id, sort_order ASC, created_at DESC);

ALTER TABLE public.product_chapters
  ALTER COLUMN visible_before_purchase SET DEFAULT 2;

ALTER TABLE public.support_requests
  ADD COLUMN IF NOT EXISTS product_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS order_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_support_requests_product_id
  ON public.support_requests (product_id)
  WHERE product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_requests_order_id
  ON public.support_requests (order_id)
  WHERE order_id IS NOT NULL;

-- ============================================================================
-- 2. Non-Destructive Data Normalization & Entitlement Backfill
-- ============================================================================
-- Clamp any NULL or negative sort_order on product_reviews safely
UPDATE public.product_reviews
SET sort_order = 0
WHERE sort_order IS NULL OR sort_order < 0;

-- Backfill missing customer_library entitlements ONLY for orders already confirmed 'paid'
INSERT INTO public.customer_library (
  customer_id,
  order_id,
  product_id,
  title,
  category_label,
  short_format,
  version,
  license_key,
  unlocked_at
)
SELECT
  o.customer_id,
  o.id,
  oi.product_id,
  oi.product_title,
  'Digital Edition',
  'Digital',
  'v1.0',
  'AX-' ||
    UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 4)) ||
    '-' ||
    UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 5, 4)),
  COALESCE(o.paid_at, o.created_at, NOW())
FROM public.orders o
JOIN public.order_items oi ON oi.order_id = o.id
LEFT JOIN public.customer_library cl
  ON cl.order_id = oi.order_id
  AND cl.product_id = oi.product_id
WHERE o.payment_status = 'paid'
  AND cl.id IS NULL
ON CONFLICT (order_id, product_id) DO NOTHING;

-- Ensure order_items decimal discount constraint supports 0..99.99%
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.order_items'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%discount_percent%'
  LOOP
    EXECUTE format('ALTER TABLE public.order_items DROP CONSTRAINT %I', r.conname);
  END LOOP;

  ALTER TABLE public.order_items
    ADD CONSTRAINT order_items_discount_percent_check
    CHECK (discount_percent >= 0 AND discount_percent <= 99.99);
END
$$;

-- Ensure one-review-per-customer unique index exists (halts safely without deletion if duplicates exist)
DO $$
DECLARE
  v_dup_count INTEGER := 0;
  v_dup_sample TEXT := '';
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'product_reviews'
      AND indexname = 'uidx_product_reviews_one_per_customer'
  ) THEN
    SELECT
      COUNT(*),
      COALESCE(
        string_agg(
          format('(product_id=%s, customer_id=%s, count=%s)', product_id, customer_id, cnt),
          '; '
        ),
        ''
      )
    INTO v_dup_count, v_dup_sample
    FROM (
      SELECT product_id, customer_id, COUNT(*) AS cnt
      FROM public.product_reviews
      WHERE customer_id IS NOT NULL
        AND is_admin_curated = FALSE
      GROUP BY product_id, customer_id
      HAVING COUNT(*) > 1
      ORDER BY product_id, customer_id
      LIMIT 10
    ) dups;

    IF v_dup_count > 0 THEN
      RAISE NOTICE 'Skipped creating uidx_product_reviews_one_per_customer: % duplicate group(s) found (%). Resolve manually before creating unique index.', v_dup_count, v_dup_sample;
    ELSE
      CREATE UNIQUE INDEX uidx_product_reviews_one_per_customer
        ON public.product_reviews (product_id, customer_id)
        WHERE customer_id IS NOT NULL AND is_admin_curated = FALSE;
    END IF;
  END IF;
END
$$;

-- ============================================================================
-- 3. Enforce Private Storage Bucket & Restrictive Policy
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('aurax-deliverables', 'aurax-deliverables', FALSE, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 52428800;

DROP POLICY IF EXISTS "aurax_deliverables_admin_select" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_select"
  ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_admin_insert" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_insert"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_admin_update" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_update"
  ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'aurax-deliverables' AND public.is_admin())
  WITH CHECK (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_admin_delete" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_delete"
  ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_restrict_to_admin" ON storage.objects;
CREATE POLICY "aurax_deliverables_restrict_to_admin"
  ON storage.objects AS RESTRICTIVE FOR ALL TO public
  USING ((bucket_id IS DISTINCT FROM 'aurax-deliverables') OR public.is_admin())
  WITH CHECK ((bucket_id IS DISTINCT FROM 'aurax-deliverables') OR public.is_admin());

-- ============================================================================
-- 4. Repair Latest Hardened RPC Definitions & Security Grants
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_storefront_product_reviews(p_product_id TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_pid TEXT := trim(COALESCE(p_product_id, ''));
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN := FALSE;
  v_is_unlocked BOOLEAN := FALSE;
  v_setting public.product_review_settings%ROWTYPE;
  v_has_setting BOOLEAN := FALSE;
  v_total_count INTEGER := 0;
  v_avg_rating NUMERIC := 0;
  v_visible_limit INTEGER := NULL;
  v_effective_visible INTEGER := 0;
  v_reviews JSONB := '[]'::jsonb;
BEGIN
  IF v_pid = '' THEN
    RETURN jsonb_build_object(
      'ok', true,
      'productId', v_pid,
      'totalCount', 0,
      'visibleCount', 0,
      'lockedCount', 0,
      'averageRating', 0,
      'displayReviewCount', null,
      'displayRating', null,
      'unlockedForCustomer', false,
      'visibleReviewLimit', null,
      'reviews', '[]'::jsonb
    );
  END IF;

  IF v_uid IS NOT NULL THEN
    v_is_admin := public.is_admin();
    IF v_is_admin THEN
      v_is_unlocked := TRUE;
    ELSE
      SELECT COALESCE(u.unlocked, FALSE)
      INTO v_is_unlocked
      FROM public.customer_review_unlocks u
      WHERE u.customer_id = v_uid
        AND u.product_id = v_pid
      LIMIT 1;
      v_is_unlocked := COALESCE(v_is_unlocked, FALSE);
    END IF;
  END IF;

  SELECT *
  INTO v_setting
  FROM public.product_review_settings
  WHERE product_id = v_pid;
  v_has_setting := FOUND;

  SELECT COUNT(*)::integer, COALESCE(ROUND(AVG(rating)::numeric, 2), 0)
  INTO v_total_count, v_avg_rating
  FROM public.product_reviews
  WHERE product_id = v_pid;

  IF v_has_setting THEN
    v_visible_limit := v_setting.visible_review_count;
  END IF;

  IF v_is_unlocked OR v_visible_limit IS NULL THEN
    v_effective_visible := v_total_count;
  ELSE
    v_effective_visible := LEAST(v_total_count, GREATEST(0, v_visible_limit));
  END IF;

  SELECT COALESCE(jsonb_agg(to_jsonb(r_row)), '[]'::jsonb)
  INTO v_reviews
  FROM (
    SELECT
      id,
      product_id,
      author,
      rating,
      comment,
      is_admin_curated,
      sort_order,
      created_at,
      (customer_id IS NOT NULL AND v_uid IS NOT NULL AND customer_id = v_uid) AS is_own_review
    FROM public.product_reviews
    WHERE product_id = v_pid
    ORDER BY sort_order ASC, created_at DESC, id ASC
    LIMIT v_effective_visible
  ) r_row;

  RETURN jsonb_build_object(
    'ok', true,
    'productId', v_pid,
    'totalCount', v_total_count,
    'visibleCount', jsonb_array_length(v_reviews),
    'lockedCount', GREATEST(0, v_total_count - jsonb_array_length(v_reviews)),
    'averageRating', v_avg_rating,
    'displayReviewCount', CASE WHEN v_has_setting THEN v_setting.display_review_count ELSE NULL END,
    'displayRating', CASE WHEN v_has_setting THEN v_setting.display_rating ELSE NULL END,
    'unlockedForCustomer', v_is_unlocked,
    'visibleReviewLimit', v_visible_limit,
    'reviews', v_reviews
  );
END;
$$;

-- Re-assert strict least-privilege RLS policies on product_reviews & support_requests
DROP POLICY IF EXISTS "product_reviews_public_select" ON public.product_reviews;
DROP POLICY IF EXISTS "product_reviews_own_or_admin_select" ON public.product_reviews;
CREATE POLICY "product_reviews_own_or_admin_select"
  ON public.product_reviews FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "support_requests_select_own_or_admin" ON public.support_requests;
CREATE POLICY "support_requests_select_own_or_admin"
  ON public.support_requests FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "support_requests_admin_all" ON public.support_requests;
CREATE POLICY "support_requests_admin_all"
  ON public.support_requests FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Re-assert least-privilege grants
REVOKE ALL ON TABLE
  public.orders,
  public.order_items,
  public.customer_library,
  public.order_audit_logs,
  public.toropay_webhook_events,
  public.product_deliverables,
  public.customer_profiles,
  public.product_reviews,
  public.product_review_settings,
  public.customer_review_unlocks,
  public.product_chapters,
  public.cashback_coupons,
  public.order_cashback_redemptions,
  public.customer_messages,
  public.support_requests,
  public.support_request_rate_limits
FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.orders TO authenticated;
GRANT SELECT ON public.order_items TO authenticated;
GRANT SELECT ON public.customer_library TO authenticated;
GRANT SELECT ON public.order_audit_logs TO authenticated;
GRANT SELECT ON public.toropay_webhook_events TO authenticated;
GRANT ALL ON public.product_deliverables TO authenticated;
GRANT SELECT ON public.customer_profiles TO authenticated;
GRANT UPDATE (full_name) ON public.customer_profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_reviews TO authenticated;
GRANT SELECT ON public.customer_review_unlocks TO authenticated;
GRANT SELECT ON public.order_cashback_redemptions TO authenticated;
GRANT SELECT ON public.customer_messages TO authenticated;
GRANT SELECT ON public.support_requests TO authenticated;

GRANT ALL ON TABLE
  public.orders,
  public.order_items,
  public.customer_library,
  public.order_audit_logs,
  public.toropay_webhook_events,
  public.product_deliverables,
  public.customer_profiles,
  public.product_reviews,
  public.product_review_settings,
  public.customer_review_unlocks,
  public.product_chapters,
  public.cashback_coupons,
  public.order_cashback_redemptions,
  public.customer_messages,
  public.support_requests,
  public.support_request_rate_limits
TO service_role;

REVOKE ALL ON FUNCTION public.get_storefront_product_reviews(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_storefront_product_reviews(TEXT) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.mark_my_support_reply_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_support_reply_read(UUID) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  TO service_role;

REVOKE ALL ON FUNCTION public.aurax_consume_support_rate_limit(JSONB, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_consume_support_rate_limit(JSONB, INTEGER, INTEGER)
  TO service_role;
