-- AuraX Migration: Admin-Controlled Reviews & Per-Customer Unlocking, Chapters Default 2, Direct Assistance Inbox, & Service-Role Hardening
-- Additive & idempotent: safe to run after 20261203000001..20261206000001.

-- 1. Product Reviews: explicit sort order + lock-safe storefront visibility + per-customer unlocks
ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_sort
  ON public.product_reviews (product_id, sort_order ASC, created_at DESC);

CREATE TABLE IF NOT EXISTS public.product_review_settings (
  product_id TEXT PRIMARY KEY,
  visible_review_count INTEGER NULL
    CHECK (visible_review_count IS NULL OR (visible_review_count >= 0 AND visible_review_count <= 10000)),
  display_review_count INTEGER NULL
    CHECK (display_review_count IS NULL OR display_review_count >= 0),
  display_rating NUMERIC(3, 2) NULL
    CHECK (display_rating IS NULL OR (display_rating >= 0 AND display_rating <= 5)),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_product_review_settings_updated_at ON public.product_review_settings;
CREATE TRIGGER trg_product_review_settings_updated_at
  BEFORE UPDATE ON public.product_review_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

ALTER TABLE public.product_review_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_review_settings_admin_all" ON public.product_review_settings;
CREATE POLICY "product_review_settings_admin_all"
  ON public.product_review_settings
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.product_review_settings FROM anon, authenticated;
GRANT ALL ON public.product_review_settings TO service_role;

CREATE TABLE IF NOT EXISTS public.customer_review_unlocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  unlocked BOOLEAN NOT NULL DEFAULT TRUE,
  unlocked_by TEXT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (customer_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_review_unlocks_customer_product
  ON public.customer_review_unlocks (customer_id, product_id);

CREATE INDEX IF NOT EXISTS idx_customer_review_unlocks_product_unlocked
  ON public.customer_review_unlocks (product_id, unlocked);

DROP TRIGGER IF EXISTS trg_customer_review_unlocks_updated_at ON public.customer_review_unlocks;
CREATE TRIGGER trg_customer_review_unlocks_updated_at
  BEFORE UPDATE ON public.customer_review_unlocks
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

ALTER TABLE public.customer_review_unlocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_review_unlocks_select_own_or_admin" ON public.customer_review_unlocks;
CREATE POLICY "customer_review_unlocks_select_own_or_admin"
  ON public.customer_review_unlocks
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_review_unlocks_admin_all" ON public.customer_review_unlocks;
CREATE POLICY "customer_review_unlocks_admin_all"
  ON public.customer_review_unlocks
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.customer_review_unlocks FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.customer_review_unlocks FROM authenticated;
GRANT SELECT ON public.customer_review_unlocks TO authenticated;
GRANT ALL ON public.customer_review_unlocks TO service_role;

-- Harden direct SELECT on public.product_reviews so locked reviews are NEVER queryable via raw PostgREST
DROP POLICY IF EXISTS "product_reviews_public_select" ON public.product_reviews;
DROP POLICY IF EXISTS "product_reviews_own_or_admin_select" ON public.product_reviews;
CREATE POLICY "product_reviews_own_or_admin_select"
  ON public.product_reviews
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

REVOKE SELECT, INSERT, UPDATE, DELETE ON public.product_reviews FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_reviews TO authenticated;
GRANT ALL ON public.product_reviews TO service_role;

-- Server-enforced storefront reviews reader (does NOT auto-unlock after purchase; uses explicit customer_review_unlocks only)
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
    'unlockedForCustomer', v_is_unlocked,
    'visibleReviewLimit', v_visible_limit,
    'reviews', v_reviews
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_storefront_product_reviews(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_storefront_product_reviews(TEXT) TO anon, authenticated, service_role;

-- 2. Chapters default visibility before purchase: 2 chapters (instead of 3)
ALTER TABLE public.product_chapters
  ALTER COLUMN visible_before_purchase SET DEFAULT 2;

UPDATE public.product_chapters
SET visible_before_purchase = 2
WHERE visible_before_purchase = 3;

-- 3. Direct Assistance / Customer Support Requests (Private Admin Inbox + Customer Tracking)
CREATE TABLE IF NOT EXISTS public.support_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code TEXT NOT NULL UNIQUE,
  customer_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL CHECK (char_length(trim(requester_name)) BETWEEN 1 AND 160),
  requester_email TEXT NOT NULL CHECK (char_length(trim(requester_email)) BETWEEN 3 AND 254),
  topic TEXT NOT NULL CHECK (char_length(trim(topic)) BETWEEN 1 AND 160),
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 5000),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  admin_reply TEXT NULL CHECK (admin_reply IS NULL OR char_length(trim(admin_reply)) <= 5000),
  replied_by TEXT NULL,
  replied_at TIMESTAMPTZ NULL,
  customer_read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_requests_customer_created
  ON public.support_requests (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_requests_status_created
  ON public.support_requests (status, created_at DESC);

DROP TRIGGER IF EXISTS trg_support_requests_updated_at ON public.support_requests;
CREATE TRIGGER trg_support_requests_updated_at
  BEFORE UPDATE ON public.support_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "support_requests_select_own_or_admin" ON public.support_requests;
CREATE POLICY "support_requests_select_own_or_admin"
  ON public.support_requests
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "support_requests_admin_all" ON public.support_requests;
CREATE POLICY "support_requests_admin_all"
  ON public.support_requests
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.support_requests FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.support_requests FROM authenticated;
GRANT SELECT ON public.support_requests TO authenticated;
GRANT ALL ON public.support_requests TO service_role;

CREATE OR REPLACE FUNCTION public.mark_my_support_reply_read(p_request_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := NOW();
  v_row public.support_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.support_requests
  SET customer_read_at = COALESCE(customer_read_at, v_now)
  WHERE id = p_request_id
    AND customer_id = v_uid
    AND admin_reply IS NOT NULL
  RETURNING * INTO v_row;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Support request reply not found.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_row.id,
    'customer_read_at', v_row.customer_read_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.mark_my_support_reply_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_support_reply_read(UUID) TO authenticated, service_role;

-- 4. Regression & Service Role Grant Hardening across all critical AuraX tables
GRANT ALL ON TABLE
  public.orders,
  public.order_items,
  public.order_audit_logs,
  public.customer_library,
  public.product_deliverables,
  public.product_chapters,
  public.cashback_coupons,
  public.order_cashback_redemptions,
  public.customer_messages,
  public.customer_profiles,
  public.product_reviews,
  public.product_review_settings,
  public.customer_review_unlocks,
  public.support_requests
TO service_role;

REVOKE ALL ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  TO service_role;
