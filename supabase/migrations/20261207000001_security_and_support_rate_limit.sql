-- Migration: Security hardening for aurax_admin_decide_order_payment (H1) & support-request rate limiting
-- Apply after 20261206000002_reviews_unlocks_assistance_chapters.sql
--
-- Pre-deployment read-only inspection note:
-- Confirm the live body of public.is_admin() in Supabase SQL Editor before applying:
--   SELECT pg_get_functiondef('public.is_admin()'::regprocedure);
-- This migration preserves public.is_admin() and all existing function EXECUTE grants unchanged.

-- 1. Fix H1: Replace public.aurax_admin_decide_order_payment authorization gate.
--    Previous versions checked `OR current_user IN ('postgres', 'supabase_admin', 'service_role')`.
--    Inside a SECURITY DEFINER function owned by postgres, `current_user` always resolves to the
--    function owner ('postgres'), causing that check to evaluate TRUE for every caller.
--    Fix: remove `current_user` trust, lock `search_path = public, auth, pg_temp`, require either
--    verified `service_role` context or authenticated `auth.uid() IS NOT NULL AND public.is_admin() IS TRUE`,
--    validate non-empty `p_actor_id`, and preserve exact existing grants (service_role only).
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

  -- Lock optional cashback redemption BEFORE updating order/library so cap failures abort cleanly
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

-- Preserve existing grants unchanged (service_role only)
REVOKE ALL ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  TO service_role;

-- 2. Private hashed support-request rate limit store & atomic window-check RPC
--    Stores ONLY scope ('email'|'user'|'ip') and 64-char SHA-256 hex digest (no plaintext PII/IPs).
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

ALTER TABLE public.support_request_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.support_request_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.support_request_rate_limits TO service_role;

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

  -- Prune stale expired entries older than 2 windows (best-effort housekeeping)
  DELETE FROM public.support_request_rate_limits
  WHERE window_started_at < (v_now - make_interval(secs => GREATEST(v_window * 2, 3600)));

  -- Pass 1: Deterministically ensure rows exist and acquire row locks in sorted key order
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

  -- If any locked bucket exceeded the quota, reject without advancing counters
  IF v_retry_after > 0 THEN
    RETURN jsonb_build_object(
      'ok', true,
      'allowed', false,
      'retry_after_seconds', v_retry_after,
      'window_seconds', v_window,
      'max_requests', v_max
    );
  END IF;

  -- Pass 2: Advance all locked buckets (reset expired windows cleanly)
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

REVOKE ALL ON FUNCTION public.aurax_consume_support_rate_limit(JSONB, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_consume_support_rate_limit(JSONB, INTEGER, INTEGER)
  TO service_role;
