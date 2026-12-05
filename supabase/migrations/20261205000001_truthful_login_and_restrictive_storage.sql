-- AuraX Final Login Tracking & Private Storage Policy Hardening
-- Additive migration: safe to run after 20261203000001, 20261204000001, and 20261204000002.

-- 1. Truthful Customer Login Tracking (derived solely from auth.users.last_sign_in_at)
-- Remove legacy client-parameterized signature so callers cannot pass p_is_login_event := true.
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
    -- Preserve suspended state: a customer can never reactivate a suspended account
    v_next_status := CASE
      WHEN v_existing.status = 'suspended' THEN 'suspended'
      WHEN v_auth_user.email_confirmed_at IS NOT NULL THEN 'active'
      ELSE 'pending_confirmation'
    END;

    -- Track a login strictly when authoritative auth.users.last_sign_in_at is newer
    -- than the previously recorded profile last_login_at.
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

-- Keep protected profile columns inaccessible to direct customer updates and lock down RPC grants
REVOKE ALL ON public.customer_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.customer_profiles TO authenticated;
GRANT UPDATE (full_name) ON public.customer_profiles TO authenticated;

REVOKE ALL ON FUNCTION public.sync_my_customer_profile() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_my_customer_profile() TO authenticated;

-- 2. Private Storage Policy Hardening for aurax-deliverables
-- Guarantee bucket stays private and max 50 MB
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('aurax-deliverables', 'aurax-deliverables', FALSE, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 52428800;

-- Bucket-specific RESTRICTIVE policy covering SELECT, INSERT, UPDATE, and DELETE.
-- Even if permissive storage.objects policies exist from prior setup, any access to
-- bucket_id = 'aurax-deliverables' requires public.is_admin() = TRUE.
-- Other buckets remain unaffected; Edge Functions using service_role bypass RLS for signed URLs.
DROP POLICY IF EXISTS "aurax_deliverables_restrict_to_admin" ON storage.objects;
CREATE POLICY "aurax_deliverables_restrict_to_admin"
  ON storage.objects
  AS RESTRICTIVE
  FOR ALL
  TO public
  USING ((bucket_id IS DISTINCT FROM 'aurax-deliverables') OR public.is_admin())
  WITH CHECK ((bucket_id IS DISTINCT FROM 'aurax-deliverables') OR public.is_admin());
