-- AuraX Private Deliverables Storage Bucket + RLS & Function Hardening
-- Additive migration: safe to run after 20261203000001 and 20261204000001.

-- 1. Create private Supabase Storage bucket for protected product PDFs & archives (50 MB max per file)
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('aurax-deliverables', 'aurax-deliverables', FALSE, 52428800)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 52428800;

-- 2. Extend public.product_deliverables to reference private Storage objects instead of Base64 JSON blobs
ALTER TABLE public.product_deliverables
  ADD COLUMN IF NOT EXISTS storage_bucket TEXT,
  ADD COLUMN IF NOT EXISTS storage_path TEXT,
  ADD COLUMN IF NOT EXISTS file_size_bytes BIGINT;

-- 3. Strict Storage RLS: ONLY verified admins can upload/read/modify/delete objects directly.
-- Customers NEVER get direct Storage access; paid downloads receive short-lived signed URLs via Edge Function.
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

-- 4. Tighten customer_profiles & product_reviews RLS, column privileges & immutable-field triggers idempotently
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

-- Non-destructive check before creating one-review-per-customer-per-product unique index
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
        'Migration halted non-destructively: detected % duplicate non-curated review group(s) on (product_id, customer_id): %. Inspect public.product_reviews and resolve duplicates manually before rerunning to create uidx_product_reviews_one_per_customer.',
        v_dup_count,
        v_dup_sample;
    END IF;

    CREATE UNIQUE INDEX uidx_product_reviews_one_per_customer
      ON public.product_reviews (product_id, customer_id)
      WHERE customer_id IS NOT NULL AND is_admin_curated = FALSE;
  END IF;
END
$$;

-- 5. Transactional, race-condition-safe admin order payment confirmation & rejection RPC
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
SET search_path = public
AS $$
DECLARE
  v_order public.orders%ROWTYPE;
  v_updated public.orders%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_clean_tx TEXT := NULLIF(trim(COALESCE(p_transaction_reference, '')), '');
  v_item RECORD;
  v_meta JSONB;
  v_license_key TEXT;
  v_unlocked_count INTEGER := 0;
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin', 'service_role')
    OR public.is_admin()
  ) THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'FORBIDDEN',
      'error', 'Verified admin authorization is required.'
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

  IF p_action = 'confirm' THEN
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
      p_actor_id,
      'payment_confirmed_unlocked',
      v_order.payment_status,
      'paid',
      jsonb_build_object(
        'manual_confirmation', true,
        'transaction_reference', COALESCE(v_clean_tx, v_order.provider_transaction_id),
        'unlocked_items', v_unlocked_count,
        'note', NULLIF(trim(COALESCE(p_note, '')), '')
      )
    );

    RETURN jsonb_build_object(
      'ok', true,
      'status', 200,
      'order', to_jsonb(v_updated),
      'unlocked_count', v_unlocked_count
    );
  END IF;

  -- p_action = 'reject'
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
    p_actor_id,
    'admin_rejected_payment',
    v_order.payment_status,
    'rejected',
    jsonb_build_object(
      'manual_rejection', true,
      'transaction_reference', COALESCE(v_clean_tx, v_order.provider_transaction_id),
      'note', NULLIF(trim(COALESCE(p_note, '')), '')
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'status', 200,
    'order', to_jsonb(v_updated)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  TO service_role;

-- 6. Defense-in-depth grants & search_path hardening
REVOKE ALL ON public.orders FROM anon;
REVOKE ALL ON public.order_items FROM anon;
REVOKE ALL ON public.customer_library FROM anon;
REVOKE ALL ON public.order_audit_logs FROM anon;
REVOKE ALL ON public.toropay_webhook_events FROM anon;
REVOKE ALL ON public.product_deliverables FROM anon;
REVOKE ALL ON public.customer_profiles FROM anon;

REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.order_items FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.customer_library FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.order_audit_logs FROM authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.toropay_webhook_events FROM authenticated;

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
