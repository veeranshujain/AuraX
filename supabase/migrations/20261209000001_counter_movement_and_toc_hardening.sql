-- AuraX Migration: Live Counter Movement Modes & Bounds + TOC Hardening Support
-- Additive migration only. Preserves all existing tables, data, H1 auth fixes, and service_role grants.

ALTER TABLE public.aurax_live_counters
  ADD COLUMN IF NOT EXISTS movement_mode TEXT NOT NULL DEFAULT 'both';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'aurax_live_counters_movement_mode_check'
      AND conrelid = 'public.aurax_live_counters'::regclass
  ) THEN
    ALTER TABLE public.aurax_live_counters
      ADD CONSTRAINT aurax_live_counters_movement_mode_check
      CHECK (movement_mode IN ('static', 'increasing', 'decreasing', 'both'));
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.aurax_get_and_tick_counter(
  p_counter_key TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_row public.aurax_live_counters%ROWTYPE;
  v_now TIMESTAMPTZ := NOW();
  v_elapsed NUMERIC;
  v_steps INTEGER;
  v_step INTEGER;
  v_val INTEGER;
  v_min INTEGER;
  v_max INTEGER;
  v_delta INTEGER;
  v_roll DOUBLE PRECISION;
  v_today DATE;
  v_tz TEXT;
  v_mode TEXT;
BEGIN
  IF auth.role() <> 'service_role' THEN
    RETURN jsonb_build_object('ok', false, 'status', 403, 'error', 'Service role authorization required.');
  END IF;

  IF p_counter_key NOT IN ('online_visitors', 'purchased_today') THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Unsupported counter key.');
  END IF;

  SELECT * INTO v_row
  FROM public.aurax_live_counters
  WHERE counter_key = p_counter_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'status', 404, 'error', 'Counter not found.');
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
  v_max := CASE
    WHEN v_row.max_value IS NOT NULL THEN GREATEST(v_min, v_row.max_value)
    ELSE NULL
  END;
  v_mode := COALESCE(NULLIF(trim(v_row.movement_mode), ''), 'both');
  IF v_mode NOT IN ('static', 'increasing', 'decreasing', 'both') THEN
    v_mode := 'both';
  END IF;

  v_val := GREATEST(v_min, v_row.current_value);
  IF v_max IS NOT NULL AND v_val > v_max THEN
    v_val := v_max;
  END IF;

  -- Daily reset at start of configured day for purchased_today
  IF p_counter_key = 'purchased_today' AND v_row.last_reset_date IS DISTINCT FROM v_today THEN
    v_val := GREATEST(v_min, v_row.baseline_value);
    IF v_max IS NOT NULL AND v_val > v_max THEN
      v_val := v_max;
    END IF;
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
    IF p_counter_key = 'online_visitors' AND v_mode = 'static' THEN
      v_val := GREATEST(v_min, v_row.baseline_value);
      IF v_max IS NOT NULL AND v_val > v_max THEN
        v_val := v_max;
      END IF;
      IF v_val IS DISTINCT FROM v_row.current_value THEN
        UPDATE public.aurax_live_counters
        SET
          current_value = v_val,
          last_tick_at = v_now,
          updated_at = v_now
        WHERE counter_key = p_counter_key
        RETURNING * INTO v_row;
      END IF;
    ELSE
      v_elapsed := GREATEST(0, EXTRACT(EPOCH FROM (v_now - v_row.last_tick_at)));
      v_steps := LEAST(24, FLOOR(v_elapsed / GREATEST(5, v_row.update_interval_seconds))::INTEGER);

      IF v_steps >= 1 THEN
        FOR v_step IN 1..v_steps LOOP
          v_roll := random();
          IF p_counter_key = 'online_visitors' THEN
            IF v_mode = 'increasing' THEN
              v_delta := CASE WHEN v_roll < 0.30 THEN 0 ELSE 1 END;
            ELSIF v_mode = 'decreasing' THEN
              v_delta := CASE WHEN v_roll < 0.30 THEN 0 ELSE -1 END;
            ELSE
              -- Gradual random +/-1 steps strictly within [v_min, v_max]
              IF v_roll < 0.40 THEN
                v_delta := -1;
              ELSIF v_roll < 0.56 THEN
                v_delta := 0;
              ELSE
                v_delta := 1;
              END IF;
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
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'counter_key', v_row.counter_key,
    'current_value', v_row.current_value,
    'baseline_value', v_row.baseline_value,
    'min_value', v_row.min_value,
    'max_value', v_row.max_value,
    'movement_mode', COALESCE(v_row.movement_mode, 'both'),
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

-- Replace counter configure signature cleanly to support min/max bounds & movement_mode
DROP FUNCTION IF EXISTS public.aurax_admin_configure_counter(TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT);
DROP FUNCTION IF EXISTS public.aurax_admin_configure_counter(TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT, INTEGER, INTEGER, TEXT);

CREATE OR REPLACE FUNCTION public.aurax_admin_configure_counter(
  p_counter_key TEXT,
  p_current_value INTEGER DEFAULT NULL,
  p_baseline_value INTEGER DEFAULT NULL,
  p_update_interval_seconds INTEGER DEFAULT NULL,
  p_enabled BOOLEAN DEFAULT NULL,
  p_timezone TEXT DEFAULT NULL,
  p_min_value INTEGER DEFAULT NULL,
  p_max_value INTEGER DEFAULT NULL,
  p_movement_mode TEXT DEFAULT NULL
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
  v_min INTEGER;
  v_max INTEGER;
  v_mode TEXT;
  v_current INTEGER;
  v_baseline INTEGER;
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

  v_min := CASE
    WHEN p_counter_key = 'online_visitors' THEN GREATEST(1, COALESCE(p_min_value, v_row.min_value, 1))
    ELSE GREATEST(0, COALESCE(p_min_value, v_row.min_value, 0))
  END;

  v_max := COALESCE(p_max_value, v_row.max_value);
  IF v_max IS NOT NULL AND v_max < v_min THEN
    v_max := v_min;
  END IF;

  v_mode := COALESCE(NULLIF(trim(COALESCE(p_movement_mode, '')), ''), v_row.movement_mode, 'both');
  IF v_mode NOT IN ('static', 'increasing', 'decreasing', 'both') THEN
    RETURN jsonb_build_object('ok', false, 'status', 400, 'error', 'Invalid counter movement mode.');
  END IF;

  v_baseline := COALESCE(p_baseline_value, v_row.baseline_value);
  v_baseline := GREATEST(v_min, v_baseline);
  IF v_max IS NOT NULL AND v_baseline > v_max THEN
    v_baseline := v_max;
  END IF;

  v_current := COALESCE(p_current_value, v_row.current_value);
  v_current := GREATEST(v_min, v_current);
  IF v_max IS NOT NULL AND v_current > v_max THEN
    v_current := v_max;
  END IF;

  UPDATE public.aurax_live_counters
  SET
    current_value = v_current,
    baseline_value = v_baseline,
    min_value = v_min,
    max_value = v_max,
    movement_mode = v_mode,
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

REVOKE ALL ON FUNCTION public.aurax_admin_configure_counter(TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT, INTEGER, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_admin_configure_counter(TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT, INTEGER, INTEGER, TEXT)
  TO service_role;
