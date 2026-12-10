-- AuraX Master Upgrade Migration
-- Strictly additive migration preserving all existing data, orders, deliverables, RLS,
-- public.is_admin(), aurax_admin_decide_order_payment (H1), and support rate-limiting.

-- 1. Orders: add non-destructive soft-archive metadata for Admin Data Management
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ NULL,
  ADD COLUMN IF NOT EXISTS archived_by TEXT NULL,
  ADD COLUMN IF NOT EXISTS archive_reason TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_orders_archived_at
  ON public.orders (archived_at);

-- 2. Live Persistent Counters (Online Visitors + Purchased Today)
CREATE TABLE IF NOT EXISTS public.aurax_live_counters (
  counter_key TEXT PRIMARY KEY CHECK (counter_key IN ('online_visitors', 'purchased_today')),
  current_value INTEGER NOT NULL DEFAULT 0 CHECK (current_value >= 0),
  baseline_value INTEGER NOT NULL DEFAULT 0 CHECK (baseline_value >= 0),
  min_value INTEGER NOT NULL DEFAULT 0 CHECK (min_value >= 0),
  max_value INTEGER NULL,
  update_interval_seconds INTEGER NOT NULL DEFAULT 30 CHECK (update_interval_seconds BETWEEN 5 AND 3600),
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  last_reset_date DATE NOT NULL DEFAULT ((NOW() AT TIME ZONE 'Asia/Kolkata')::date),
  last_tick_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.aurax_live_counters ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can view live counters" ON public.aurax_live_counters;
CREATE POLICY "Public can view live counters"
  ON public.aurax_live_counters
  FOR SELECT
  TO anon, authenticated
  USING (true);

REVOKE ALL ON TABLE public.aurax_live_counters FROM PUBLIC;
GRANT SELECT ON TABLE public.aurax_live_counters TO anon, authenticated;
GRANT ALL ON TABLE public.aurax_live_counters TO service_role;

INSERT INTO public.aurax_live_counters (
  counter_key,
  current_value,
  baseline_value,
  min_value,
  max_value,
  update_interval_seconds,
  enabled,
  timezone,
  last_reset_date,
  last_tick_at,
  updated_at
)
VALUES
  (
    'online_visitors',
    24,
    24,
    1,
    9999,
    18,
    TRUE,
    'Asia/Kolkata',
    (NOW() AT TIME ZONE 'Asia/Kolkata')::date,
    NOW(),
    NOW()
  ),
  (
    'purchased_today',
    548,
    548,
    0,
    NULL,
    45,
    TRUE,
    'Asia/Kolkata',
    (NOW() AT TIME ZONE 'Asia/Kolkata')::date,
    NOW(),
    NOW()
  )
ON CONFLICT (counter_key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.aurax_get_and_tick_counter(
  p_counter_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_row public.aurax_live_counters%ROWTYPE;
  v_tz TEXT;
  v_today DATE;
  v_val INTEGER;
  v_elapsed NUMERIC;
  v_steps INTEGER;
  v_step INTEGER;
  v_roll DOUBLE PRECISION;
  v_delta INTEGER;
  v_min INTEGER;
  v_max INTEGER;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 403,
      'code', 'FORBIDDEN',
      'error', 'Service role authorization required.'
    );
  END IF;

  IF p_counter_key NOT IN ('online_visitors', 'purchased_today') THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_COUNTER_KEY',
      'error', 'Unsupported counter key.'
    );
  END IF;

  SELECT *
  INTO v_row
  FROM public.aurax_live_counters
  WHERE counter_key = p_counter_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 404,
      'code', 'COUNTER_NOT_FOUND',
      'error', 'Counter row missing.'
    );
  END IF;

  v_tz := COALESCE(NULLIF(trim(v_row.timezone), ''), 'Asia/Kolkata');
  BEGIN
    v_today := (v_now AT TIME ZONE v_tz)::date;
  EXCEPTION WHEN OTHERS THEN
    v_tz := 'Asia/Kolkata';
    v_today := (v_now AT TIME ZONE v_tz)::date;
  END;

  v_min := CASE
    WHEN p_counter_key = 'online_visitors' THEN GREATEST(1, v_row.min_value)
    ELSE GREATEST(0, v_row.min_value)
  END;
  v_max := v_row.max_value;
  v_val := GREATEST(v_min, v_row.current_value);

  -- Daily reset at start of configured day for purchased_today
  IF p_counter_key = 'purchased_today' AND v_row.last_reset_date IS DISTINCT FROM v_today THEN
    v_val := GREATEST(v_min, v_row.baseline_value);
    UPDATE public.aurax_live_counters
    SET
      current_value = v_val,
      last_reset_date = v_today,
      last_tick_at = v_now,
      updated_at = v_now
    WHERE counter_key = p_counter_key
    RETURNING * INTO v_row;
  END IF;

  IF v_row.enabled THEN
    v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (v_now - v_row.last_tick_at)));
    v_steps := LEAST(24, FLOOR(v_elapsed / GREATEST(5, v_row.update_interval_seconds))::INTEGER);

    IF v_steps >= 1 THEN
      FOR v_step IN 1..v_steps LOOP
        v_roll := random();
        IF p_counter_key = 'online_visitors' THEN
          -- Realistic organic fluctuation: mostly +1/+2 with occasional -1 dip, bounded cleanly >= 1
          IF v_roll < 0.28 THEN
            v_delta := -1;
          ELSIF v_roll < 0.38 THEN
            v_delta := 0;
          ELSIF v_roll < 0.82 THEN
            v_delta := 1;
          ELSE
            v_delta := 2;
          END IF;
        ELSE
          -- Purchased today ticks incrementally upward from daily baseline
          IF v_roll < 0.25 THEN
            v_delta := 0;
          ELSIF v_roll < 0.88 THEN
            v_delta := 1;
          ELSE
            v_delta := 2;
          END IF;
        END IF;

        v_val := GREATEST(v_min, v_val + v_delta);
        IF v_max IS NOT NULL AND v_val > v_max THEN
          v_val := v_max;
        END IF;
      END LOOP;

      UPDATE public.aurax_live_counters
      SET
        current_value = v_val,
        last_tick_at = v_now,
        updated_at = v_now
      WHERE counter_key = p_counter_key
      RETURNING * INTO v_row;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'counter_key', v_row.counter_key,
    'current_value', v_row.current_value,
    'baseline_value', v_row.baseline_value,
    'min_value', v_row.min_value,
    'max_value', v_row.max_value,
    'update_interval_seconds', v_row.update_interval_seconds,
    'enabled', v_row.enabled,
    'timezone', v_row.timezone,
    'last_reset_date', v_row.last_reset_date,
    'last_tick_at', v_row.last_tick_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aurax_get_and_tick_counter(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_get_and_tick_counter(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.aurax_admin_configure_counter(
  p_counter_key TEXT,
  p_current_value INTEGER DEFAULT NULL,
  p_baseline_value INTEGER DEFAULT NULL,
  p_update_interval_seconds INTEGER DEFAULT NULL,
  p_enabled BOOLEAN DEFAULT NULL,
  p_timezone TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_row public.aurax_live_counters%ROWTYPE;
  v_tz TEXT;
  v_today DATE;
BEGIN
  IF NOT (
    auth.role() = 'service_role'
    OR (auth.role() = 'authenticated' AND auth.uid() IS NOT NULL AND (public.is_admin() IS TRUE))
  ) THEN
    RETURN jsonb_build_object('ok', false, 'status', 403, 'error', 'Admin authorization required.');
  END IF;

  IF p_counter_key NOT IN ('online_visitors', 'purchased_today') THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid counter key.');
  END IF;

  SELECT * INTO v_row
  FROM public.aurax_live_counters
  WHERE counter_key = p_counter_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'error', 'Counter not found.');
  END IF;

  v_tz := COALESCE(NULLIF(trim(COALESCE(p_timezone, '')), ''), v_row.timezone, 'Asia/Kolkata');
  BEGIN
    v_today := (v_now AT TIME ZONE v_tz)::date;
  EXCEPTION WHEN OTHERS THEN
    v_tz := v_row.timezone;
    v_today := v_row.last_reset_date;
  END;

  UPDATE public.aurax_live_counters
  SET
    current_value = CASE
      WHEN p_current_value IS NULL THEN v_row.current_value
      WHEN p_counter_key = 'online_visitors' THEN GREATEST(1, p_current_value)
      ELSE GREATEST(0, p_current_value)
    END,
    baseline_value = CASE
      WHEN p_baseline_value IS NULL THEN v_row.baseline_value
      WHEN p_counter_key = 'online_visitors' THEN GREATEST(1, p_baseline_value)
      ELSE GREATEST(0, p_baseline_value)
    END,
    update_interval_seconds = CASE
      WHEN p_update_interval_seconds IS NULL THEN v_row.update_interval_seconds
      ELSE LEAST(3600, GREATEST(5, p_update_interval_seconds))
    END,
    enabled = COALESCE(p_enabled, v_row.enabled),
    timezone = v_tz,
    last_reset_date = COALESCE(v_today, v_row.last_reset_date),
    last_tick_at = v_now,
    updated_at = v_now
  WHERE counter_key = p_counter_key
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'counter', to_jsonb(v_row));
END;
$$;

REVOKE ALL ON FUNCTION public.aurax_admin_configure_counter(TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_configure_counter(TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT)
  TO service_role;

-- Optional background pg_cron tick when pg_cron extension is available
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule('aurax_counters_tick_minutely')
    WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'aurax_counters_tick_minutely');

    PERFORM cron.schedule(
      'aurax_counters_tick_minutely',
      '* * * * *',
      $cron$
        SELECT public.aurax_get_and_tick_counter('online_visitors');
        SELECT public.aurax_get_and_tick_counter('purchased_today');
      $cron$
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

-- 3. 1:1 Personal Consultancy Tables
CREATE TABLE IF NOT EXISTS public.consultancy_enquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name TEXT NOT NULL CHECK (char_length(full_name) BETWEEN 1 AND 120),
  email TEXT NOT NULL CHECK (char_length(email) BETWEEN 3 AND 160),
  phone_optional TEXT NULL,
  topic TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 200),
  problem_statement TEXT NOT NULL CHECK (char_length(problem_statement) BETWEEN 5 AND 4000),
  preferred_date DATE NULL,
  preferred_slot TEXT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed', 'scheduled', 'archived')),
  admin_notes TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consultancy_enquiries_created
  ON public.consultancy_enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultancy_enquiries_customer
  ON public.consultancy_enquiries (customer_id);

ALTER TABLE public.consultancy_enquiries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers view own consultancy enquiries" ON public.consultancy_enquiries;
CREATE POLICY "Customers view own consultancy enquiries"
  ON public.consultancy_enquiries
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR (public.is_admin() IS TRUE));

DROP POLICY IF EXISTS "Admins manage consultancy enquiries" ON public.consultancy_enquiries;
CREATE POLICY "Admins manage consultancy enquiries"
  ON public.consultancy_enquiries
  FOR ALL
  TO authenticated
  USING (public.is_admin() IS TRUE)
  WITH CHECK (public.is_admin() IS TRUE);

GRANT SELECT ON TABLE public.consultancy_enquiries TO authenticated;
GRANT ALL ON TABLE public.consultancy_enquiries TO service_role;

CREATE TABLE IF NOT EXISTS public.consultancy_bookings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_code TEXT NOT NULL UNIQUE,
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_name TEXT NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 120),
  customer_email TEXT NOT NULL CHECK (char_length(customer_email) BETWEEN 3 AND 160),
  topic TEXT NOT NULL CHECK (char_length(topic) BETWEEN 1 AND 200),
  problem_statement TEXT NOT NULL CHECK (char_length(problem_statement) BETWEEN 5 AND 4000),
  session_date DATE NOT NULL,
  session_slot TEXT NOT NULL,
  duration_minutes INTEGER NOT NULL DEFAULT 45 CHECK (duration_minutes BETWEEN 15 AND 240),
  fee_inr NUMERIC(10, 2) NOT NULL DEFAULT 0 CHECK (fee_inr >= 0),
  payment_status TEXT NOT NULL DEFAULT 'pending' CHECK (payment_status IN ('pending', 'paid', 'cancelled')),
  payment_reference TEXT NULL,
  session_status TEXT NOT NULL DEFAULT 'pending' CHECK (session_status IN ('pending', 'confirmed', 'completed', 'cancelled')),
  session_instructions TEXT NULL,
  ebook_storage_bucket TEXT NULL,
  ebook_storage_path TEXT NULL,
  ebook_file_name TEXT NULL,
  ebook_mime_type TEXT NULL,
  ebook_file_size_bytes BIGINT NULL,
  ebook_delivery_status TEXT NOT NULL DEFAULT 'pending' CHECK (ebook_delivery_status IN ('pending', 'ready', 'delivered')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_consultancy_bookings_customer
  ON public.consultancy_bookings (customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_consultancy_bookings_status
  ON public.consultancy_bookings (session_status, payment_status);

ALTER TABLE public.consultancy_bookings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers view own consultancy bookings" ON public.consultancy_bookings;
CREATE POLICY "Customers view own consultancy bookings"
  ON public.consultancy_bookings
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR (public.is_admin() IS TRUE));

DROP POLICY IF EXISTS "Admins manage consultancy bookings" ON public.consultancy_bookings;
CREATE POLICY "Admins manage consultancy bookings"
  ON public.consultancy_bookings
  FOR ALL
  TO authenticated
  USING (public.is_admin() IS TRUE)
  WITH CHECK (public.is_admin() IS TRUE);

GRANT SELECT ON TABLE public.consultancy_bookings TO authenticated;
GRANT ALL ON TABLE public.consultancy_bookings TO service_role;

-- Allow verified admins to manage private personalized consultancy ebooks under aurax-deliverables/consultancy/...
DROP POLICY IF EXISTS "Admins manage consultancy ebooks in private storage" ON storage.objects;
CREATE POLICY "Admins manage consultancy ebooks in private storage"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'aurax-deliverables'
    AND name LIKE 'consultancy/%'
    AND (public.is_admin() IS TRUE)
  )
  WITH CHECK (
    bucket_id = 'aurax-deliverables'
    AND name LIKE 'consultancy/%'
    AND (public.is_admin() IS TRUE)
  );

-- 4. Consented Real Website Analytics Events (Strict Separation from Estimated Promotional Counters)
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  session_hash TEXT NOT NULL CHECK (char_length(session_hash) BETWEEN 8 AND 128),
  customer_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  event_type TEXT NOT NULL CHECK (event_type IN ('page_view', 'product_view', 'add_to_cart', 'checkout_initiated')),
  product_id TEXT NULL,
  path TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at
  ON public.analytics_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_type_created
  ON public.analytics_events (event_type, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_analytics_events_product_type
  ON public.analytics_events (product_id, event_type);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read analytics events" ON public.analytics_events;
CREATE POLICY "Admins can read analytics events"
  ON public.analytics_events
  FOR SELECT
  TO authenticated
  USING (public.is_admin() IS TRUE);

REVOKE ALL ON TABLE public.analytics_events FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.analytics_events TO authenticated;
GRANT ALL ON TABLE public.analytics_events TO service_role;

-- 5. Compliance: Consent Records & Customer Data Deletion Requests
CREATE TABLE IF NOT EXISTS public.privacy_consent_records (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  visitor_hash TEXT NOT NULL CHECK (char_length(visitor_hash) BETWEEN 8 AND 128),
  essential BOOLEAN NOT NULL DEFAULT TRUE,
  analytics BOOLEAN NOT NULL DEFAULT FALSE,
  marketing BOOLEAN NOT NULL DEFAULT FALSE,
  consent_version TEXT NOT NULL DEFAULT '2026-12-08',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_privacy_consent_customer
  ON public.privacy_consent_records (customer_id)
  WHERE customer_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_privacy_consent_visitor
  ON public.privacy_consent_records (visitor_hash)
  WHERE customer_id IS NULL;

ALTER TABLE public.privacy_consent_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users view own privacy consent" ON public.privacy_consent_records;
CREATE POLICY "Users view own privacy consent"
  ON public.privacy_consent_records
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR (public.is_admin() IS TRUE));

REVOKE ALL ON TABLE public.privacy_consent_records FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.privacy_consent_records TO authenticated;
GRANT ALL ON TABLE public.privacy_consent_records TO service_role;

CREATE TABLE IF NOT EXISTS public.data_deletion_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_code TEXT NOT NULL UNIQUE,
  customer_id UUID NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  requester_email TEXT NOT NULL CHECK (char_length(requester_email) BETWEEN 3 AND 160),
  requester_name TEXT NOT NULL CHECK (char_length(requester_name) BETWEEN 1 AND 120),
  reason TEXT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_review', 'completed', 'rejected')),
  admin_note TEXT NULL,
  processed_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_data_deletion_requests_created
  ON public.data_deletion_requests (created_at DESC);

ALTER TABLE public.data_deletion_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Customers view own deletion requests" ON public.data_deletion_requests;
CREATE POLICY "Customers view own deletion requests"
  ON public.data_deletion_requests
  FOR SELECT
  TO authenticated
  USING (customer_id = auth.uid() OR (public.is_admin() IS TRUE));

DROP POLICY IF EXISTS "Admins manage deletion requests" ON public.data_deletion_requests;
CREATE POLICY "Admins manage deletion requests"
  ON public.data_deletion_requests
  FOR ALL
  TO authenticated
  USING (public.is_admin() IS TRUE)
  WITH CHECK (public.is_admin() IS TRUE);

REVOKE ALL ON TABLE public.data_deletion_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.data_deletion_requests TO authenticated;
GRANT ALL ON TABLE public.data_deletion_requests TO service_role;

-- 6. Private AI Uploads Bucket & Per-User Isolated History Tables
INSERT INTO storage.buckets (id, name, public, file_size_limit)
VALUES ('aurax-ai-uploads', 'aurax-ai-uploads', FALSE, 20971520)
ON CONFLICT (id) DO UPDATE
SET public = FALSE,
    file_size_limit = 20971520;

DROP POLICY IF EXISTS "Users manage own private AI uploads" ON storage.objects;
CREATE POLICY "Users manage own private AI uploads"
  ON storage.objects
  FOR ALL
  TO authenticated
  USING (
    bucket_id = 'aurax-ai-uploads'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR (public.is_admin() IS TRUE)
    )
  )
  WITH CHECK (
    bucket_id = 'aurax-ai-uploads'
    AND (
      (storage.foldername(name))[1] = auth.uid()::text
      OR (public.is_admin() IS TRUE)
    )
  );

CREATE TABLE IF NOT EXISTS public.ai_user_documents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  file_type TEXT NOT NULL CHECK (char_length(file_type) BETWEEN 1 AND 120),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes >= 0),
  storage_path TEXT NULL,
  analysis_mode TEXT NOT NULL DEFAULT 'summary',
  question TEXT NULL,
  result_summary TEXT NOT NULL,
  key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  extracted_tables JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_user_documents_owner
  ON public.ai_user_documents (customer_id, created_at DESC);

ALTER TABLE public.ai_user_documents ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own AI document analyses" ON public.ai_user_documents;
CREATE POLICY "Users manage own AI document analyses"
  ON public.ai_user_documents
  FOR ALL
  TO authenticated
  USING (customer_id = auth.uid() OR (public.is_admin() IS TRUE))
  WITH CHECK (customer_id = auth.uid() OR (public.is_admin() IS TRUE));

GRANT SELECT, DELETE ON TABLE public.ai_user_documents TO authenticated;
GRANT ALL ON TABLE public.ai_user_documents TO service_role;

CREATE TABLE IF NOT EXISTS public.ai_audio_transcripts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL CHECK (char_length(file_name) BETWEEN 1 AND 255),
  mime_type TEXT NOT NULL CHECK (char_length(mime_type) BETWEEN 1 AND 120),
  file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes >= 0),
  language TEXT NOT NULL DEFAULT 'auto',
  transcript_text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ai_audio_transcripts_owner
  ON public.ai_audio_transcripts (customer_id, created_at DESC);

ALTER TABLE public.ai_audio_transcripts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own AI audio transcripts" ON public.ai_audio_transcripts;
CREATE POLICY "Users manage own AI audio transcripts"
  ON public.ai_audio_transcripts
  FOR ALL
  TO authenticated
  USING (customer_id = auth.uid() OR (public.is_admin() IS TRUE))
  WITH CHECK (customer_id = auth.uid() OR (public.is_admin() IS TRUE));

GRANT SELECT, DELETE ON TABLE public.ai_audio_transcripts TO authenticated;
GRANT ALL ON TABLE public.ai_audio_transcripts TO service_role;
