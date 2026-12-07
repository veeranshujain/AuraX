-- AuraX Consolidated Hardening & Future SQL-Only Recovery Migration
-- Strictly additive & idempotent. Safe to run on an existing live AuraX database.
-- NEVER drops or overwrites public.admin_users, public.is_admin(), public.aurax_cms_state, orders, or CMS content.
--
-- Scope note (SQL-only boundary):
-- This migration repairs/hardens PostgreSQL tables, constraints, triggers, RLS policies, grants,
-- private Storage bucket policies, and SECURITY DEFINER RPCs. Frontend UI changes and Edge Function
-- handlers (admin-orders, product-deliverable, create-order) require deploying updated app & functions.

-- ============================================================================
-- 1. Core Helper Trigger Function
-- ============================================================================
CREATE OR REPLACE FUNCTION public.aurax_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- 2. Orders, Order Items, Customer Library, Audit Logs, Webhooks, Deliverables
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL,
  customer_email TEXT NOT NULL,
  product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  original_price NUMERIC(12, 2) NOT NULL CHECK (original_price >= 0),
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (discount >= 0),
  final_amount NUMERIC(12, 2) NOT NULL CHECK (final_amount > 0),
  currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR', 'USD', 'EUR')),
  payment_provider TEXT NOT NULL DEFAULT 'toropay',
  payment_mode TEXT NOT NULL DEFAULT 'test' CHECK (payment_mode IN ('test', 'live')),
  provider_order_id TEXT,
  provider_transaction_id TEXT,
  provider_link_id TEXT,
  checkout_url TEXT,
  payment_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (payment_status IN ('pending', 'paid', 'failed', 'rejected', 'refunded')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  paid_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_customer_created
  ON public.orders (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_orders_status_created
  ON public.orders (payment_status, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_orders_provider_order_id
  ON public.orders (provider_order_id)
  WHERE provider_order_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uidx_orders_provider_transaction_id
  ON public.orders (provider_transaction_id)
  WHERE provider_transaction_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_provider_link_id
  ON public.orders (provider_link_id)
  WHERE provider_link_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  original_unit_price NUMERIC(12, 2) NOT NULL CHECK (original_unit_price >= 0),
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 99.99),
  final_unit_price NUMERIC(12, 2) NOT NULL CHECK (final_unit_price >= 0),
  line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

-- Ensure order_items allows decimal discounts up to 99.99% (idempotent)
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

CREATE TABLE IF NOT EXISTS public.customer_library (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  title TEXT NOT NULL,
  category_label TEXT NOT NULL DEFAULT '',
  short_format TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT 'v1.0',
  license_key TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_customer_library_order_product UNIQUE (order_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_customer_library_customer
  ON public.customer_library (customer_id, unlocked_at DESC);

CREATE TABLE IF NOT EXISTS public.order_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  actor_type TEXT NOT NULL CHECK (actor_type IN ('customer', 'webhook', 'admin', 'system')),
  actor_id TEXT,
  action TEXT NOT NULL,
  previous_status TEXT,
  new_status TEXT,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_audit_logs_order_created
  ON public.order_audit_logs (order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.toropay_webhook_events (
  event_id TEXT PRIMARY KEY,
  event_type TEXT NOT NULL,
  order_id TEXT REFERENCES public.orders(id) ON DELETE SET NULL,
  provider_order_id TEXT,
  provider_transaction_id TEXT,
  signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  processing_result TEXT NOT NULL DEFAULT 'processed',
  processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.product_deliverables (
  product_id TEXT PRIMARY KEY,
  file_name TEXT,
  mime_type TEXT,
  file_data_url TEXT,
  external_url TEXT,
  storage_bucket TEXT,
  storage_path TEXT,
  file_size_bytes BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.product_deliverables
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;

-- ============================================================================
-- 3. Private Storage Bucket & Restrictive Admin-Only Storage Policies
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('aurax-deliverables', 'aurax-deliverables', FALSE, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 52428800;

DROP POLICY IF EXISTS "aurax_deliverables_admin_select" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_admin_insert" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_admin_update" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (bucket_id = 'aurax-deliverables' AND public.is_admin())
  WITH CHECK (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_admin_delete" ON storage.objects;
CREATE POLICY "aurax_deliverables_admin_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (bucket_id = 'aurax-deliverables' AND public.is_admin());

DROP POLICY IF EXISTS "aurax_deliverables_restrict_to_admin" ON storage.objects;
CREATE POLICY "aurax_deliverables_restrict_to_admin"
  ON storage.objects
  AS RESTRICTIVE
  FOR ALL
  TO public
  USING ((bucket_id IS DISTINCT FROM 'aurax-deliverables') OR public.is_admin())
  WITH CHECK ((bucket_id IS DISTINCT FROM 'aurax-deliverables') OR public.is_admin());

-- ============================================================================
-- 4. Customer Profiles & Truthful Zero-Arg Login Sync RPC
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.customer_profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'pending_confirmation', 'suspended')),
  registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ,
  login_count INTEGER NOT NULL DEFAULT 0 CHECK (login_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_profiles_registered
  ON public.customer_profiles (registered_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_profiles_email
  ON public.customer_profiles (LOWER(email));

DROP TRIGGER IF EXISTS trg_customer_profiles_updated_at ON public.customer_profiles;
CREATE TRIGGER trg_customer_profiles_updated_at
  BEFORE UPDATE ON public.customer_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

CREATE OR REPLACE FUNCTION public.aurax_guard_customer_profiles()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_is_trusted BOOLEAN;
BEGIN
  v_is_trusted := (
    current_setting('aurax.internal_profile_sync', true) = '1'
    OR auth.role() = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR public.is_admin()
  );

  IF v_is_trusted THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    RAISE EXCEPTION 'Direct profile creation is restricted. Use sync_my_customer_profile().'
      USING ERRCODE = '42501';
  END IF;

  IF NEW.user_id IS DISTINCT FROM OLD.user_id
    OR NEW.email IS DISTINCT FROM OLD.email
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.registered_at IS DISTINCT FROM OLD.registered_at
    OR NEW.last_login_at IS DISTINCT FROM OLD.last_login_at
    OR NEW.login_count IS DISTINCT FROM OLD.login_count THEN
    RAISE EXCEPTION 'Protected customer profile fields cannot be modified by customers.'
      USING ERRCODE = '42501';
  END IF;

  NEW.full_name := left(trim(COALESCE(NEW.full_name, '')), 160);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_customer_profiles ON public.customer_profiles;
CREATE TRIGGER trg_guard_customer_profiles
  BEFORE INSERT OR UPDATE ON public.customer_profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_guard_customer_profiles();

DROP FUNCTION IF EXISTS public.sync_my_customer_profile(BOOLEAN);

CREATE OR REPLACE FUNCTION public.sync_my_customer_profile()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_auth_user RECORD;
  v_existing RECORD;
  v_clean_email TEXT;
  v_full_name TEXT;
  v_next_status TEXT;
  v_is_new_login BOOLEAN := FALSE;
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT id, email, raw_user_meta_data, email_confirmed_at, last_sign_in_at, created_at
  INTO v_auth_user
  FROM auth.users
  WHERE id = v_uid;

  IF NOT FOUND OR v_auth_user.email IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Authenticated user email not found.');
  END IF;

  v_clean_email := lower(trim(v_auth_user.email));
  v_full_name := COALESCE(
    NULLIF(trim(COALESCE(v_auth_user.raw_user_meta_data ->> 'full_name', '')), ''),
    NULLIF(trim(COALESCE(v_auth_user.raw_user_meta_data ->> 'name', '')), ''),
    split_part(v_clean_email, '@', 1)
  );
  v_full_name := left(v_full_name, 160);

  PERFORM set_config('aurax.internal_profile_sync', '1', true);

  SELECT user_id, status, login_count, last_login_at, registered_at
  INTO v_existing
  FROM public.customer_profiles
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    v_next_status := CASE
      WHEN v_auth_user.email_confirmed_at IS NOT NULL THEN 'active'
      ELSE 'pending_confirmation'
    END;

    v_is_new_login := (v_auth_user.last_sign_in_at IS NOT NULL);

    INSERT INTO public.customer_profiles (
      user_id,
      email,
      full_name,
      status,
      registered_at,
      last_login_at,
      login_count
    )
    VALUES (
      v_uid,
      v_clean_email,
      v_full_name,
      v_next_status,
      COALESCE(v_auth_user.created_at, v_now),
      v_auth_user.last_sign_in_at,
      CASE WHEN v_is_new_login THEN 1 ELSE 0 END
    );
  ELSE
    v_next_status := CASE
      WHEN v_existing.status = 'suspended' THEN 'suspended'
      WHEN v_auth_user.email_confirmed_at IS NOT NULL THEN 'active'
      ELSE 'pending_confirmation'
    END;

    v_is_new_login := (
      v_auth_user.last_sign_in_at IS NOT NULL
      AND (
        v_existing.last_login_at IS NULL
        OR v_auth_user.last_sign_in_at > v_existing.last_login_at
      )
    );

    UPDATE public.customer_profiles
    SET
      email = v_clean_email,
      full_name = CASE
        WHEN trim(COALESCE(full_name, '')) = '' THEN v_full_name
        ELSE full_name
      END,
      status = v_next_status,
      last_login_at = CASE
        WHEN v_is_new_login THEN v_auth_user.last_sign_in_at
        ELSE v_existing.last_login_at
      END,
      login_count = CASE
        WHEN v_is_new_login THEN COALESCE(v_existing.login_count, 0) + 1
        ELSE COALESCE(v_existing.login_count, 0)
      END
    WHERE user_id = v_uid;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

-- ============================================================================
-- 5. Product Reviews, Visibility Settings & Customer Review Unlocks
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  customer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  author TEXT NOT NULL CHECK (char_length(trim(author)) BETWEEN 1 AND 120),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL CHECK (char_length(trim(comment)) BETWEEN 1 AND 3000),
  is_admin_curated BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.product_reviews
  ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_created
  ON public.product_reviews (product_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_sort
  ON public.product_reviews (product_id, sort_order ASC, created_at DESC);

DROP TRIGGER IF EXISTS trg_product_reviews_updated_at ON public.product_reviews;
CREATE TRIGGER trg_product_reviews_updated_at
  BEFORE UPDATE ON public.product_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

CREATE OR REPLACE FUNCTION public.aurax_guard_product_reviews()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_is_privileged BOOLEAN;
BEGIN
  v_is_privileged := (
    auth.role() = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR public.is_admin()
  );

  IF v_is_privileged THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF auth.uid() IS NULL THEN
      RAISE EXCEPTION 'Authentication required to submit a review.' USING ERRCODE = '42501';
    END IF;
    IF NEW.customer_id IS DISTINCT FROM auth.uid() THEN
      RAISE EXCEPTION 'Reviews must belong to the authenticated customer.' USING ERRCODE = '42501';
    END IF;
    IF NEW.is_admin_curated IS DISTINCT FROM FALSE THEN
      RAISE EXCEPTION 'Only admins may create curated reviews.' USING ERRCODE = '42501';
    END IF;
    NEW.created_at := NOW();
    RETURN NEW;
  END IF;

  IF OLD.customer_id IS DISTINCT FROM auth.uid() OR OLD.is_admin_curated = TRUE THEN
    RAISE EXCEPTION 'Only authorized admins may moderate this review.' USING ERRCODE = '42501';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW.product_id IS DISTINCT FROM OLD.product_id
    OR NEW.customer_id IS DISTINCT FROM OLD.customer_id
    OR NEW.is_admin_curated IS DISTINCT FROM OLD.is_admin_curated
    OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Review ownership, product_id, curation, and created_at fields are immutable.'
      USING ERRCODE = '42501';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_product_reviews ON public.product_reviews;
CREATE TRIGGER trg_guard_product_reviews
  BEFORE INSERT OR UPDATE ON public.product_reviews
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_guard_product_reviews();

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
      RAISE EXCEPTION
        'Recovery halted non-destructively: detected % duplicate non-curated review group(s) on (product_id, customer_id): %. Inspect public.product_reviews and resolve duplicates manually.',
        v_dup_count,
        v_dup_sample;
    END IF;

    CREATE UNIQUE INDEX uidx_product_reviews_one_per_customer
      ON public.product_reviews (product_id, customer_id)
      WHERE customer_id IS NOT NULL AND is_admin_curated = FALSE;
  END IF;
END
$$;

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

-- ============================================================================
-- 6. Product Chapters (Protected Table, Default 2 Visible Before Purchase)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.product_chapters (
  product_id TEXT PRIMARY KEY,
  chapters JSONB NOT NULL DEFAULT '[]'::jsonb,
  visible_before_purchase INTEGER NOT NULL DEFAULT 2 CHECK (visible_before_purchase >= 0 AND visible_before_purchase <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.product_chapters
  ALTER COLUMN visible_before_purchase SET DEFAULT 2;

DROP TRIGGER IF EXISTS trg_product_chapters_updated_at ON public.product_chapters;
CREATE TRIGGER trg_product_chapters_updated_at
  BEFORE UPDATE ON public.product_chapters
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

-- ============================================================================
-- 7. Cashback Coupons, Redemptions & Personal Customer Messages
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.cashback_coupons (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL,
  cashback_percent NUMERIC(5, 2) NOT NULL CHECK (cashback_percent > 0 AND cashback_percent <= 100),
  max_redemptions INTEGER NOT NULL CHECK (max_redemptions >= 1 AND max_redemptions <= 1000000),
  successful_redemptions INTEGER NOT NULL DEFAULT 0 CHECK (successful_redemptions >= 0 AND successful_redemptions <= max_redemptions),
  min_purchase_inr NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (min_purchase_inr >= 0),
  expires_at TIMESTAMPTZ NULL,
  one_per_customer BOOLEAN NOT NULL DEFAULT TRUE,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  description TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uidx_cashback_coupons_code_upper
  ON public.cashback_coupons (UPPER(trim(code)));

DROP TRIGGER IF EXISTS trg_cashback_coupons_updated_at ON public.cashback_coupons;
CREATE TRIGGER trg_cashback_coupons_updated_at
  BEFORE UPDATE ON public.cashback_coupons
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.order_cashback_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL UNIQUE REFERENCES public.orders(id) ON DELETE CASCADE,
  coupon_id UUID NOT NULL REFERENCES public.cashback_coupons(id) ON DELETE RESTRICT,
  coupon_code TEXT NOT NULL,
  customer_id UUID NOT NULL,
  upi_id TEXT NOT NULL,
  paid_amount_inr NUMERIC(10, 2) NOT NULL CHECK (paid_amount_inr >= 1),
  cashback_percent NUMERIC(5, 2) NOT NULL CHECK (cashback_percent > 0 AND cashback_percent <= 100),
  cashback_amount_inr NUMERIC(10, 2) NOT NULL CHECK (cashback_amount_inr >= 0),
  cashback_status TEXT NOT NULL DEFAULT 'pending' CHECK (cashback_status IN ('pending', 'processing', 'completed', 'cancelled')),
  payout_reference TEXT NULL,
  admin_note TEXT NULL,
  processed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_cashback_redemptions_coupon_customer
  ON public.order_cashback_redemptions (coupon_id, customer_id);

CREATE INDEX IF NOT EXISTS idx_order_cashback_redemptions_customer_created
  ON public.order_cashback_redemptions (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_order_cashback_redemptions_status
  ON public.order_cashback_redemptions (cashback_status);

DROP TRIGGER IF EXISTS trg_order_cashback_redemptions_updated_at ON public.order_cashback_redemptions;
CREATE TRIGGER trg_order_cashback_redemptions_updated_at
  BEFORE UPDATE ON public.order_cashback_redemptions
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

CREATE TABLE IF NOT EXISTS public.customer_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID NOT NULL,
  sender_admin_id TEXT NULL,
  subject TEXT NOT NULL CHECK (char_length(trim(subject)) BETWEEN 1 AND 200),
  body TEXT NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 5000),
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_messages_recipient_created
  ON public.customer_messages (recipient_user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_customer_messages_recipient_unread
  ON public.customer_messages (recipient_user_id, is_read);

DROP TRIGGER IF EXISTS trg_customer_messages_updated_at ON public.customer_messages;
CREATE TRIGGER trg_customer_messages_updated_at
  BEFORE UPDATE ON public.customer_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

CREATE OR REPLACE FUNCTION public.mark_my_message_read(p_message_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_now TIMESTAMPTZ := NOW();
  v_updated public.customer_messages%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.customer_messages
  SET
    is_read = TRUE,
    read_at = COALESCE(read_at, v_now)
  WHERE id = p_message_id
    AND recipient_user_id = v_uid
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'Message not found.');
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'id', v_updated.id,
    'is_read', v_updated.is_read,
    'read_at', v_updated.read_at
  );
END;
$$;

-- ============================================================================
-- 8. Direct Assistance Support Requests (with Optional product_id & order_id)
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.support_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_code TEXT NOT NULL UNIQUE,
  customer_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  requester_name TEXT NOT NULL CHECK (char_length(trim(requester_name)) BETWEEN 1 AND 160),
  requester_email TEXT NOT NULL CHECK (char_length(trim(requester_email)) BETWEEN 3 AND 254),
  topic TEXT NOT NULL CHECK (char_length(trim(topic)) BETWEEN 1 AND 160),
  message TEXT NOT NULL CHECK (char_length(trim(message)) BETWEEN 1 AND 5000),
  product_id TEXT NULL,
  order_id TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'resolved')),
  admin_reply TEXT NULL CHECK (admin_reply IS NULL OR char_length(trim(admin_reply)) <= 5000),
  replied_by TEXT NULL,
  replied_at TIMESTAMPTZ NULL,
  customer_read_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Nullable optional links: General assistance requests keep product_id IS NULL and order_id IS NULL
ALTER TABLE public.support_requests
  ADD COLUMN IF NOT EXISTS product_id TEXT NULL,
  ADD COLUMN IF NOT EXISTS order_id TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_support_requests_customer_created
  ON public.support_requests (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_requests_status_created
  ON public.support_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_support_requests_product_id
  ON public.support_requests (product_id)
  WHERE product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_support_requests_order_id
  ON public.support_requests (order_id)
  WHERE order_id IS NOT NULL;

DROP TRIGGER IF EXISTS trg_support_requests_updated_at ON public.support_requests;
CREATE TRIGGER trg_support_requests_updated_at
  BEFORE UPDATE ON public.support_requests
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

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

-- ============================================================================
-- 9. H1-Hardened Transactional Payment Decision RPC (No current_user Bypass)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.aurax_admin_decide_order_payment(
  p_order_id TEXT,
  p_action TEXT,
  p_actor_id TEXT,
  p_transaction_reference TEXT DEFAULT NULL,
  p_note TEXT DEFAULT NULL,
  p_catalog_meta JSONB DEFAULT '{}'::jsonb
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_updated public.orders%ROWTYPE;
  v_redemption public.order_cashback_redemptions%ROWTYPE;
  v_has_redemption BOOLEAN := FALSE;
  v_coupon public.cashback_coupons%ROWTYPE;
  v_other_paid_count INTEGER := 0;
  v_now TIMESTAMPTZ := NOW();
  v_clean_tx TEXT := NULLIF(trim(COALESCE(p_transaction_reference, '')), '');
  v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
  v_clean_actor TEXT := NULLIF(trim(COALESCE(p_actor_id, '')), '');
  v_item RECORD;
  v_meta JSONB;
  v_license_key TEXT;
  v_unlocked_count INTEGER := 0;
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR (
      auth.role() = 'authenticated'
      AND auth.uid() IS NOT NULL
      AND (public.is_admin() IS TRUE)
    )
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'FORBIDDEN',
      'error', 'Verified admin authorization is required.'
    );
  END IF;

  IF v_clean_actor IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_ACTOR',
      'error', 'Verified admin actor identifier is required.'
    );
  END IF;

  IF p_action NOT IN ('confirm', 'reject') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_ACTION',
      'error', 'Unsupported admin action.'
    );
  END IF;

  SELECT *
  INTO v_order
  FROM public.orders
  WHERE id = trim(COALESCE(p_order_id, ''))
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 404,
      'code', 'ORDER_NOT_FOUND',
      'error', 'Order not found.'
    );
  END IF;

  IF v_order.payment_status = 'paid' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'ORDER_ALREADY_PAID',
      'error', 'This order is already confirmed as Paid and cannot be modified.'
    );
  END IF;

  IF v_order.payment_status = 'rejected' THEN
    IF p_action = 'confirm' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'status', 409,
        'code', 'ORDER_REJECTED',
        'error', 'This order was rejected and cannot be confirmed without an explicit recovery flow.'
      );
    END IF;
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'ORDER_ALREADY_REJECTED',
      'error', 'This order has already been rejected.'
    );
  END IF;

  IF v_order.payment_status <> 'pending' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'ORDER_STATUS_CONFLICT',
      'error', format('Order status is already "%s" and cannot be modified.', v_order.payment_status)
    );
  END IF;

  SELECT *
  INTO v_redemption
  FROM public.order_cashback_redemptions
  WHERE order_id = v_order.id
  FOR UPDATE;
  v_has_redemption := FOUND;

  IF p_action = 'confirm' THEN
    IF v_has_redemption AND v_redemption.cashback_status <> 'cancelled' THEN
      SELECT *
      INTO v_coupon
      FROM public.cashback_coupons
      WHERE id = v_redemption.coupon_id
      FOR UPDATE;

      IF NOT FOUND THEN
        RETURN jsonb_build_object(
          'ok', false,
          'status', 409,
          'code', 'COUPON_NOT_FOUND',
          'error', 'Associated cashback coupon no longer exists.'
        );
      END IF;

      IF v_coupon.successful_redemptions >= v_coupon.max_redemptions THEN
        RETURN jsonb_build_object(
          'ok', false,
          'status', 409,
          'code', 'COUPON_LIMIT_EXCEEDED',
          'error', format(
            'Cannot confirm cashback coupon %s: maximum successful redemptions (%s) already reached.',
            v_coupon.code,
            v_coupon.max_redemptions
          )
        );
      END IF;

      IF v_coupon.one_per_customer THEN
        SELECT COUNT(*)
        INTO v_other_paid_count
        FROM public.order_cashback_redemptions r
        JOIN public.orders o ON o.id = r.order_id
        WHERE r.coupon_id = v_coupon.id
          AND r.customer_id = v_order.customer_id
          AND r.id <> v_redemption.id
          AND o.payment_status = 'paid'
          AND r.cashback_status <> 'cancelled';

        IF v_other_paid_count > 0 THEN
          RETURN jsonb_build_object(
            'ok', false,
            'status', 409,
            'code', 'COUPON_CUSTOMER_LIMIT',
            'error', format(
              'Customer has already received cashback on coupon %s (one per customer).',
              v_coupon.code
            )
          );
        END IF;
      END IF;

      UPDATE public.cashback_coupons
      SET successful_redemptions = successful_redemptions + 1
      WHERE id = v_coupon.id;
    END IF;

    UPDATE public.orders
    SET
      payment_status = 'paid',
      paid_at = COALESCE(paid_at, v_now),
      provider_transaction_id = COALESCE(provider_transaction_id, v_clean_tx)
    WHERE id = v_order.id
      AND payment_status = 'pending'
    RETURNING * INTO v_updated;

    IF NOT FOUND THEN
      RETURN jsonb_build_object(
        'ok', false,
        'status', 409,
        'code', 'ORDER_STATUS_CONFLICT',
        'error', 'Order status changed concurrently. Refresh orders and try again.'
      );
    END IF;

    FOR v_item IN
      SELECT product_id, product_title
      FROM public.order_items
      WHERE order_id = v_order.id
      ORDER BY created_at ASC
    LOOP
      v_meta := COALESCE(p_catalog_meta -> v_item.product_id, '{}'::jsonb);
      v_license_key :=
        'AX-' ||
        UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 1, 4)) ||
        '-' ||
        UPPER(SUBSTR(REPLACE(gen_random_uuid()::text, '-', ''), 5, 4));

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
      VALUES (
        v_order.customer_id,
        v_order.id,
        v_item.product_id,
        v_item.product_title,
        COALESCE(NULLIF(trim(COALESCE(v_meta ->> 'categoryLabel', '')), ''), 'Digital Edition'),
        COALESCE(NULLIF(trim(COALESCE(v_meta ->> 'shortFormat', '')), ''), 'Digital'),
        COALESCE(NULLIF(trim(COALESCE(v_meta ->> 'version', '')), ''), 'v1.0'),
        v_license_key,
        v_now
      )
      ON CONFLICT (order_id, product_id) DO NOTHING;

      v_unlocked_count := v_unlocked_count + 1;
    END LOOP;

    INSERT INTO public.order_audit_logs (
      order_id,
      actor_type,
      actor_id,
      action,
      previous_status,
      new_status,
      details
    )
    VALUES (
      v_order.id,
      'admin',
      v_clean_actor,
      'payment_confirmed_unlocked',
      v_order.payment_status,
      'paid',
      jsonb_build_object(
        'manual_confirmation', true,
        'transaction_reference', COALESCE(v_clean_tx, v_order.provider_transaction_id),
        'unlocked_items', v_unlocked_count,
        'cashback_coupon', CASE WHEN v_has_redemption THEN v_redemption.coupon_code ELSE NULL END,
        'note', v_clean_note
      )
    );

    RETURN jsonb_build_object(
      'ok', true,
      'status', 200,
      'order', to_jsonb(v_updated),
      'unlocked_count', v_unlocked_count
    );
  END IF;

  UPDATE public.orders
  SET
    payment_status = 'rejected',
    provider_transaction_id = COALESCE(v_clean_tx, provider_transaction_id)
  WHERE id = v_order.id
    AND payment_status = 'pending'
  RETURNING * INTO v_updated;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 409,
      'code', 'ORDER_STATUS_CONFLICT',
      'error', 'Order status changed concurrently. Refresh orders and try again.'
    );
  END IF;

  IF v_has_redemption AND v_redemption.cashback_status <> 'cancelled' THEN
    UPDATE public.order_cashback_redemptions
    SET
      cashback_status = 'cancelled',
      admin_note = COALESCE(v_clean_note, 'Order payment rejected before cashback eligibility.'),
      processed_at = v_now
    WHERE id = v_redemption.id;
  END IF;

  INSERT INTO public.order_audit_logs (
    order_id,
    actor_type,
    actor_id,
    action,
    previous_status,
    new_status,
    details
  )
  VALUES (
    v_order.id,
    'admin',
    v_clean_actor,
    'admin_rejected_payment',
    v_order.payment_status,
    'rejected',
    jsonb_build_object(
      'manual_rejection', true,
      'transaction_reference', COALESCE(v_clean_tx, v_order.provider_transaction_id),
      'cashback_cancelled', v_has_redemption,
      'note', v_clean_note
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'status', 200,
    'order', to_jsonb(v_updated)
  );
END;
$$;

-- ============================================================================
-- 10. Support Request Rate Limiting Table & Strict Parameter Validation RPC
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.support_request_rate_limits (
  scope TEXT NOT NULL CHECK (scope IN ('email', 'user', 'ip')),
  identifier_hash TEXT NOT NULL CHECK (identifier_hash ~ '^[0-9a-f]{64}$'),
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (scope, identifier_hash)
);

CREATE INDEX IF NOT EXISTS idx_support_request_rate_limits_window
  ON public.support_request_rate_limits (window_started_at);

CREATE OR REPLACE FUNCTION public.aurax_consume_support_rate_limit(
  p_buckets JSONB,
  p_window_seconds INTEGER DEFAULT 900,
  p_max_requests INTEGER DEFAULT 5
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_window INTEGER := p_window_seconds;
  v_max INTEGER := p_max_requests;
  v_bucket RECORD;
  v_row public.support_request_rate_limits%ROWTYPE;
  v_expires_at TIMESTAMPTZ;
  v_retry_after INTEGER := 0;
  v_remaining INTEGER;
  v_count INTEGER := 0;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'FORBIDDEN',
      'error', 'Service role authorization required.'
    );
  END IF;

  IF v_window IS NULL OR v_window < 60 OR v_window > 86400 OR v_max IS NULL OR v_max < 1 OR v_max > 100 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_RATE_LIMIT',
      'error', 'Rate-limit window must be 60-86400 seconds and max requests must be 1-100.'
    );
  END IF;

  IF p_buckets IS NULL OR jsonb_typeof(p_buckets) <> 'array' OR jsonb_array_length(p_buckets) = 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_BUCKETS',
      'error', 'At least one hashed rate-limit bucket is required.'
    );
  END IF;

  IF jsonb_array_length(p_buckets) > 5 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'TOO_MANY_BUCKETS',
      'error', 'Too many rate-limit buckets.'
    );
  END IF;

  DELETE FROM public.support_request_rate_limits
  WHERE window_started_at < (v_now - make_interval(secs => GREATEST(v_window * 2, 3600)));

  FOR v_bucket IN
    SELECT DISTINCT
      lower(trim(COALESCE(elem ->> 'scope', ''))) AS scope,
      lower(trim(COALESCE(elem ->> 'identifier_hash', ''))) AS identifier_hash
    FROM jsonb_array_elements(p_buckets) AS elem
    ORDER BY 1 ASC, 2 ASC
  LOOP
    v_count := v_count + 1;
    IF v_bucket.scope NOT IN ('email', 'user', 'ip')
       OR v_bucket.identifier_hash !~ '^[0-9a-f]{64}$' THEN
      RETURN jsonb_build_object(
        'ok', false,
        'status', 400,
        'code', 'INVALID_BUCKET_KEY',
        'error', 'Invalid rate-limit scope or hash format.'
      );
    END IF;

    INSERT INTO public.support_request_rate_limits (
      scope,
      identifier_hash,
      window_started_at,
      request_count,
      updated_at
    )
    VALUES (
      v_bucket.scope,
      v_bucket.identifier_hash,
      v_now,
      0,
      v_now
    )
    ON CONFLICT (scope, identifier_hash) DO NOTHING;

    SELECT *
    INTO v_row
    FROM public.support_request_rate_limits
    WHERE scope = v_bucket.scope
      AND identifier_hash = v_bucket.identifier_hash
    FOR UPDATE;

    v_expires_at := v_row.window_started_at + make_interval(secs => v_window);
    IF v_expires_at > v_now AND v_row.request_count >= v_max THEN
      v_remaining := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_expires_at - v_now)))::INTEGER);
      IF v_remaining > v_retry_after THEN
        v_retry_after := v_remaining;
      END IF;
    END IF;
  END LOOP;

  IF v_count = 0 THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_BUCKETS',
      'error', 'At least one hashed rate-limit bucket is required.'
    );
  END IF;

  IF v_retry_after > 0 THEN
    RETURN jsonb_build_object(
      'ok', true,
      'allowed', false,
      'retry_after_seconds', v_retry_after,
      'window_seconds', v_window,
      'max_requests', v_max
    );
  END IF;

  FOR v_bucket IN
    SELECT DISTINCT
      lower(trim(COALESCE(elem ->> 'scope', ''))) AS scope,
      lower(trim(COALESCE(elem ->> 'identifier_hash', ''))) AS identifier_hash
    FROM jsonb_array_elements(p_buckets) AS elem
    ORDER BY 1 ASC, 2 ASC
  LOOP
    UPDATE public.support_request_rate_limits
    SET
      window_started_at = CASE
        WHEN window_started_at + make_interval(secs => v_window) <= v_now THEN v_now
        ELSE window_started_at
      END,
      request_count = CASE
        WHEN window_started_at + make_interval(secs => v_window) <= v_now THEN 1
        ELSE request_count + 1
      END,
      updated_at = v_now
    WHERE scope = v_bucket.scope
      AND identifier_hash = v_bucket.identifier_hash;
  END LOOP;

  RETURN jsonb_build_object(
    'ok', true,
    'allowed', true,
    'retry_after_seconds', 0,
    'window_seconds', v_window,
    'max_requests', v_max
  );
END;
$$;

-- ============================================================================
-- 11. Enforce RLS Policies & Least-Privilege Grants Across All Tables/RPCs
-- ============================================================================
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.toropay_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_deliverables ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_review_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_review_unlocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_chapters ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cashback_coupons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_cashback_redemptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_request_rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "orders_select_own_or_admin" ON public.orders;
CREATE POLICY "orders_select_own_or_admin"
  ON public.orders FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "order_items_select_own_or_admin" ON public.order_items;
CREATE POLICY "order_items_select_own_or_admin"
  ON public.order_items FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.orders o
      WHERE o.id = order_items.order_id
        AND (o.customer_id = auth.uid() OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "customer_library_select_own_or_admin" ON public.customer_library;
CREATE POLICY "customer_library_select_own_or_admin"
  ON public.customer_library FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "order_audit_logs_admin_select" ON public.order_audit_logs;
CREATE POLICY "order_audit_logs_admin_select"
  ON public.order_audit_logs FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "toropay_webhook_events_admin_select" ON public.toropay_webhook_events;
CREATE POLICY "toropay_webhook_events_admin_select"
  ON public.toropay_webhook_events FOR SELECT TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "product_deliverables_admin_all" ON public.product_deliverables;
CREATE POLICY "product_deliverables_admin_all"
  ON public.product_deliverables FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_select_own_or_admin" ON public.customer_profiles;
CREATE POLICY "customer_profiles_select_own_or_admin"
  ON public.customer_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_admin_insert" ON public.customer_profiles;
CREATE POLICY "customer_profiles_admin_insert"
  ON public.customer_profiles FOR INSERT TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_update_own_or_admin" ON public.customer_profiles;
CREATE POLICY "customer_profiles_update_own_or_admin"
  ON public.customer_profiles FOR UPDATE TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_admin_delete" ON public.customer_profiles;
CREATE POLICY "customer_profiles_admin_delete"
  ON public.customer_profiles FOR DELETE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "product_reviews_public_select" ON public.product_reviews;
DROP POLICY IF EXISTS "product_reviews_own_or_admin_select" ON public.product_reviews;
CREATE POLICY "product_reviews_own_or_admin_select"
  ON public.product_reviews FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "product_reviews_authenticated_insert" ON public.product_reviews;
CREATE POLICY "product_reviews_authenticated_insert"
  ON public.product_reviews FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND customer_id = auth.uid()
    AND rating BETWEEN 1 AND 5
    AND char_length(trim(author)) BETWEEN 1 AND 120
    AND char_length(trim(comment)) BETWEEN 1 AND 3000
    AND (is_admin_curated = FALSE OR public.is_admin())
  );

DROP POLICY IF EXISTS "product_reviews_owner_or_admin_update" ON public.product_reviews;
CREATE POLICY "product_reviews_owner_or_admin_update"
  ON public.product_reviews FOR UPDATE TO authenticated
  USING (public.is_admin() OR (customer_id = auth.uid() AND is_admin_curated = FALSE))
  WITH CHECK (
    public.is_admin()
    OR (
      customer_id = auth.uid()
      AND is_admin_curated = FALSE
      AND rating BETWEEN 1 AND 5
      AND char_length(trim(author)) BETWEEN 1 AND 120
      AND char_length(trim(comment)) BETWEEN 1 AND 3000
    )
  );

DROP POLICY IF EXISTS "product_reviews_owner_or_admin_delete" ON public.product_reviews;
CREATE POLICY "product_reviews_owner_or_admin_delete"
  ON public.product_reviews FOR DELETE TO authenticated
  USING (public.is_admin() OR (customer_id = auth.uid() AND is_admin_curated = FALSE));

DROP POLICY IF EXISTS "product_review_settings_admin_all" ON public.product_review_settings;
CREATE POLICY "product_review_settings_admin_all"
  ON public.product_review_settings FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "customer_review_unlocks_select_own_or_admin" ON public.customer_review_unlocks;
CREATE POLICY "customer_review_unlocks_select_own_or_admin"
  ON public.customer_review_unlocks FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_review_unlocks_admin_all" ON public.customer_review_unlocks;
CREATE POLICY "customer_review_unlocks_admin_all"
  ON public.customer_review_unlocks FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "product_chapters_admin_all" ON public.product_chapters;
CREATE POLICY "product_chapters_admin_all"
  ON public.product_chapters FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "cashback_coupons_admin_all" ON public.cashback_coupons;
CREATE POLICY "cashback_coupons_admin_all"
  ON public.cashback_coupons FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "order_cashback_redemptions_select_own_or_admin" ON public.order_cashback_redemptions;
CREATE POLICY "order_cashback_redemptions_select_own_or_admin"
  ON public.order_cashback_redemptions FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "order_cashback_redemptions_admin_all" ON public.order_cashback_redemptions;
CREATE POLICY "order_cashback_redemptions_admin_all"
  ON public.order_cashback_redemptions FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "customer_messages_select_own_or_admin" ON public.customer_messages;
CREATE POLICY "customer_messages_select_own_or_admin"
  ON public.customer_messages FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_messages_admin_all" ON public.customer_messages;
CREATE POLICY "customer_messages_admin_all"
  ON public.customer_messages FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "support_requests_select_own_or_admin" ON public.support_requests;
CREATE POLICY "support_requests_select_own_or_admin"
  ON public.support_requests FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "support_requests_admin_all" ON public.support_requests;
CREATE POLICY "support_requests_admin_all"
  ON public.support_requests FOR ALL TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Table grants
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

-- Function execute grants
REVOKE ALL ON FUNCTION public.sync_my_customer_profile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_my_customer_profile() TO authenticated;

REVOKE ALL ON FUNCTION public.get_storefront_product_reviews(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_storefront_product_reviews(TEXT) TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.mark_my_message_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_message_read(UUID) TO authenticated;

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
