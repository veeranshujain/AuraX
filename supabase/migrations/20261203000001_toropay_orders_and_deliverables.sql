-- AuraX ToroPay Orders, Audit Trail, Webhook Idempotency & Protected Deliverables
-- Preserves existing public.admin_users, public.is_admin(), and public.aurax_cms_state.

-- 1. Orders table (server-authoritative pricing snapshot & ToroPay tracking)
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

-- 2. Order line items snapshot (supports single-item Buy Now & multi-item Cart checkout)
CREATE TABLE IF NOT EXISTS public.order_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_title TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  original_unit_price NUMERIC(12, 2) NOT NULL CHECK (original_unit_price >= 0),
  discount_percent NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (discount_percent >= 0 AND discount_percent <= 90),
  final_unit_price NUMERIC(12, 2) NOT NULL CHECK (final_unit_price >= 0),
  line_total NUMERIC(12, 2) NOT NULL CHECK (line_total >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_order_items_order_id
  ON public.order_items (order_id);

-- 3. Customer Library entitlements (unlocked strictly after verified payment)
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

-- 4. Order audit log (immutable record of checkout creation, webhooks, and admin confirmations)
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

-- 5. Idempotent ToroPay webhook event log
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

-- 6. Protected digital deliverables (never exposed in public aurax_cms_state)
CREATE TABLE IF NOT EXISTS public.product_deliverables (
  product_id TEXT PRIMARY KEY,
  file_name TEXT,
  mime_type TEXT,
  file_data_url TEXT,
  external_url TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Automatic updated_at trigger for public.orders
CREATE OR REPLACE FUNCTION public.aurax_touch_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_orders_updated_at ON public.orders;
CREATE TRIGGER trg_orders_updated_at
  BEFORE UPDATE ON public.orders
  FOR EACH ROW
  EXECUTE FUNCTION public.aurax_touch_updated_at();

-- Enable strict Row-Level Security on every table
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_library ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.toropay_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.product_deliverables ENABLE ROW LEVEL SECURITY;

-- Policies: customers can only SELECT their own rows; admins can SELECT all.
-- All inserts/updates/deletes on orders, items, library, audit logs, and webhooks
-- are performed exclusively by Edge Functions using service_role after verification.

DROP POLICY IF EXISTS "orders_select_own_or_admin" ON public.orders;
CREATE POLICY "orders_select_own_or_admin"
  ON public.orders
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "order_items_select_own_or_admin" ON public.order_items;
CREATE POLICY "order_items_select_own_or_admin"
  ON public.order_items
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.orders o
      WHERE o.id = order_items.order_id
        AND (o.customer_id = auth.uid() OR public.is_admin())
    )
  );

DROP POLICY IF EXISTS "customer_library_select_own_or_admin" ON public.customer_library;
CREATE POLICY "customer_library_select_own_or_admin"
  ON public.customer_library
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "order_audit_logs_admin_select" ON public.order_audit_logs;
CREATE POLICY "order_audit_logs_admin_select"
  ON public.order_audit_logs
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "toropay_webhook_events_admin_select" ON public.toropay_webhook_events;
CREATE POLICY "toropay_webhook_events_admin_select"
  ON public.toropay_webhook_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "product_deliverables_admin_all" ON public.product_deliverables;
CREATE POLICY "product_deliverables_admin_all"
  ON public.product_deliverables
  FOR ALL
  TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

-- Ensure authenticated users have read grants (filtered strictly by RLS above)
GRANT SELECT ON public.orders TO authenticated;
GRANT SELECT ON public.order_items TO authenticated;
GRANT SELECT ON public.customer_library TO authenticated;
GRANT SELECT ON public.order_audit_logs TO authenticated;
GRANT SELECT ON public.toropay_webhook_events TO authenticated;
GRANT ALL ON public.product_deliverables TO authenticated;
