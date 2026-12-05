-- AuraX Customer Profiles (Truthful Registration & Login Tracking) + Cross-Account Product Reviews
-- Additive migration: preserves existing tables, policies, and public.is_admin() RPC.

-- 1. Customer Profiles for persistent Admin customer visibility & real login activity tracking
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

ALTER TABLE public.customer_profiles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_profiles_select_own_or_admin" ON public.customer_profiles;
CREATE POLICY "customer_profiles_select_own_or_admin"
  ON public.customer_profiles
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_insert_own" ON public.customer_profiles;
DROP POLICY IF EXISTS "customer_profiles_admin_insert" ON public.customer_profiles;
CREATE POLICY "customer_profiles_admin_insert"
  ON public.customer_profiles
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_update_own_or_admin" ON public.customer_profiles;
CREATE POLICY "customer_profiles_update_own_or_admin"
  ON public.customer_profiles
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin())
  WITH CHECK (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_profiles_admin_delete" ON public.customer_profiles;
CREATE POLICY "customer_profiles_admin_delete"
  ON public.customer_profiles
  FOR DELETE
  TO authenticated
  USING (public.is_admin());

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

CREATE OR REPLACE FUNCTION public.sync_my_customer_profile(p_is_login_event BOOLEAN DEFAULT FALSE)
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
  v_now TIMESTAMPTZ := NOW();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT id, email, raw_user_meta_data, email_confirmed_at, created_at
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

  SELECT user_id, status, login_count, registered_at
  INTO v_existing
  FROM public.customer_profiles
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT FOUND THEN
    v_next_status := CASE
      WHEN v_auth_user.email_confirmed_at IS NOT NULL THEN 'active'
      ELSE 'pending_confirmation'
    END;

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
      CASE WHEN p_is_login_event THEN v_now ELSE NULL END,
      CASE WHEN p_is_login_event THEN 1 ELSE 0 END
    );
  ELSE
    -- Preserve suspended state: a customer can never reactivate a suspended account
    v_next_status := CASE
      WHEN v_existing.status = 'suspended' THEN 'suspended'
      WHEN v_auth_user.email_confirmed_at IS NOT NULL THEN 'active'
      ELSE 'pending_confirmation'
    END;

    UPDATE public.customer_profiles
    SET
      email = v_clean_email,
      full_name = CASE
        WHEN trim(COALESCE(full_name, '')) = '' THEN v_full_name
        ELSE full_name
      END,
      status = v_next_status,
      last_login_at = CASE WHEN p_is_login_event THEN v_now ELSE last_login_at END,
      login_count = CASE
        WHEN p_is_login_event THEN COALESCE(v_existing.login_count, 0) + 1
        ELSE COALESCE(v_existing.login_count, 0)
      END
    WHERE user_id = v_uid;
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

REVOKE ALL ON public.customer_profiles FROM anon, authenticated;
GRANT SELECT ON public.customer_profiles TO authenticated;
GRANT UPDATE (full_name) ON public.customer_profiles TO authenticated;
REVOKE ALL ON FUNCTION public.sync_my_customer_profile(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.sync_my_customer_profile(BOOLEAN) TO authenticated;

-- 2. Persistent Product Reviews (visible across all accounts/devices; admin-moderated)
CREATE TABLE IF NOT EXISTS public.product_reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL,
  customer_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  author TEXT NOT NULL CHECK (char_length(trim(author)) BETWEEN 1 AND 120),
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment TEXT NOT NULL CHECK (char_length(trim(comment)) BETWEEN 1 AND 3000),
  is_admin_curated BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_product_reviews_product_created
  ON public.product_reviews (product_id, created_at DESC);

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

  -- UPDATE by non-admin review owner: enforce immutable ownership & system columns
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

ALTER TABLE public.product_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_reviews_public_select" ON public.product_reviews;
CREATE POLICY "product_reviews_public_select"
  ON public.product_reviews
  FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "product_reviews_public_insert" ON public.product_reviews;
DROP POLICY IF EXISTS "product_reviews_authenticated_insert" ON public.product_reviews;
CREATE POLICY "product_reviews_authenticated_insert"
  ON public.product_reviews
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND customer_id = auth.uid()
    AND rating BETWEEN 1 AND 5
    AND char_length(trim(author)) BETWEEN 1 AND 120
    AND char_length(trim(comment)) BETWEEN 1 AND 3000
    AND (is_admin_curated = FALSE OR public.is_admin())
  );

DROP POLICY IF EXISTS "product_reviews_admin_update" ON public.product_reviews;
DROP POLICY IF EXISTS "product_reviews_owner_or_admin_update" ON public.product_reviews;
CREATE POLICY "product_reviews_owner_or_admin_update"
  ON public.product_reviews
  FOR UPDATE
  TO authenticated
  USING (
    public.is_admin()
    OR (customer_id = auth.uid() AND is_admin_curated = FALSE)
  )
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

DROP POLICY IF EXISTS "product_reviews_admin_delete" ON public.product_reviews;
DROP POLICY IF EXISTS "product_reviews_owner_or_admin_delete" ON public.product_reviews;
CREATE POLICY "product_reviews_owner_or_admin_delete"
  ON public.product_reviews
  FOR DELETE
  TO authenticated
  USING (
    public.is_admin()
    OR (customer_id = auth.uid() AND is_admin_curated = FALSE)
  );

REVOKE INSERT, UPDATE, DELETE ON public.product_reviews FROM anon;
GRANT SELECT ON public.product_reviews TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.product_reviews TO authenticated;

