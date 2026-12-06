-- AuraX Feature Upgrade: Protected Chapters, Post-Purchase Cashback Coupons, Customer Messages & Atomic Redemption Cap
-- Additive migration: safe to run after 20261203000001, 20261204000001, 20261204000002, and 20261205000001.

-- 1. Allow decimal discount percentages up to 99.99% (e.g., Base ₹149 -> Target ₹49 = 67.11% off)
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

-- 2. Private Product Chapters (Admin-managed, never stored inside public aurax_cms_state)
CREATE TABLE IF NOT EXISTS public.product_chapters (
  product_id TEXT PRIMARY KEY,
  chapters JSONB NOT NULL DEFAULT '[]'::jsonb,
  visible_before_purchase INTEGER NOT NULL DEFAULT 3 CHECK (visible_before_purchase >= 0 AND visible_before_purchase <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_product_chapters_updated_at ON public.product_chapters;
CREATE TRIGGER trg_product_chapters_updated_at
  BEFORE UPDATE ON public.product_chapters
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

ALTER TABLE public.product_chapters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_chapters_admin_all" ON public.product_chapters;
CREATE POLICY "product_chapters_admin_all"
  ON public.product_chapters
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.product_chapters FROM anon, authenticated;

-- 3. Cashback Coupons (Post-purchase manual UPI cashback, never instant checkout discount)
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

ALTER TABLE public.cashback_coupons ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cashback_coupons_admin_all" ON public.cashback_coupons;
CREATE POLICY "cashback_coupons_admin_all"
  ON public.cashback_coupons
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.cashback_coupons FROM anon, authenticated;

-- 4. Order Cashback Redemptions (Stores customer UPI ID privately, linked to order lifecycle)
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

ALTER TABLE public.order_cashback_redemptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "order_cashback_redemptions_select_own_or_admin" ON public.order_cashback_redemptions;
CREATE POLICY "order_cashback_redemptions_select_own_or_admin"
  ON public.order_cashback_redemptions
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "order_cashback_redemptions_admin_all" ON public.order_cashback_redemptions;
CREATE POLICY "order_cashback_redemptions_admin_all"
  ON public.order_cashback_redemptions
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.order_cashback_redemptions FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.order_cashback_redemptions FROM authenticated;
GRANT SELECT ON public.order_cashback_redemptions TO authenticated;

-- 5. Personal Customer Messages (Admin -> specific registered customer, private inbox)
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

ALTER TABLE public.customer_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "customer_messages_select_own_or_admin" ON public.customer_messages;
CREATE POLICY "customer_messages_select_own_or_admin"
  ON public.customer_messages
  FOR SELECT
  TO authenticated
  USING (recipient_user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "customer_messages_admin_all" ON public.customer_messages;
CREATE POLICY "customer_messages_admin_all"
  ON public.customer_messages
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

REVOKE ALL ON public.customer_messages FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.customer_messages FROM authenticated;
GRANT SELECT ON public.customer_messages TO authenticated;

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

REVOKE ALL ON FUNCTION public.mark_my_message_read(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mark_my_message_read(UUID) TO authenticated;

-- 6. Upgrade transactional admin payment confirmation & rejection RPC to atomically handle cashback redemptions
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
  v_redemption public.order_cashback_redemptions%ROWTYPE;
  v_has_redemption BOOLEAN := FALSE;
  v_coupon public.cashback_coupons%ROWTYPE;
  v_other_paid_count INTEGER := 0;
  v_now TIMESTAMPTZ := NOW();
  v_clean_tx TEXT := NULLIF(trim(COALESCE(p_transaction_reference, '')), '');
  v_clean_note TEXT := NULLIF(trim(COALESCE(p_note, '')), '');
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
      p_actor_id,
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
    p_actor_id,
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

REVOKE ALL ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_decide_order_payment(TEXT, TEXT, TEXT, TEXT, TEXT, JSONB)
  TO service_role;
