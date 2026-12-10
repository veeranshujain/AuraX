-- Additive Per-User AI Rate Limiting (Audio Studio & Document Analysis)
-- Preserves all Dec 7 security rules, INVALID_RATE_LIMIT validation, and service_role-only grants.

CREATE TABLE IF NOT EXISTS public.aurax_ai_rate_limits (
  action TEXT NOT NULL CHECK (char_length(action) BETWEEN 1 AND 64),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  request_count INTEGER NOT NULL DEFAULT 1 CHECK (request_count >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (action, user_id)
);

CREATE INDEX IF NOT EXISTS idx_aurax_ai_rate_limits_window
  ON public.aurax_ai_rate_limits (window_started_at);

ALTER TABLE public.aurax_ai_rate_limits ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.aurax_ai_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.aurax_ai_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.aurax_consume_ai_rate_limit(
  p_action TEXT,
  p_user_id UUID,
  p_window_seconds INTEGER DEFAULT 600,
  p_max_requests INTEGER DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_action TEXT := lower(trim(COALESCE(p_action, '')));
  v_window INTEGER := p_window_seconds;
  v_max INTEGER := p_max_requests;
  v_row public.aurax_ai_rate_limits%ROWTYPE;
  v_expires_at TIMESTAMPTZ;
  v_retry_after INTEGER := 0;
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

  IF v_action = '' OR char_length(v_action) > 64 OR p_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'ok', false,
      'status', 400,
      'code', 'INVALID_RATE_LIMIT_KEY',
      'error', 'Valid action and user_id required.'
    );
  END IF;

  DELETE FROM public.aurax_ai_rate_limits
  WHERE window_started_at < (v_now - make_interval(secs => GREATEST(v_window * 2, 3600)));

  INSERT INTO public.aurax_ai_rate_limits (
    action,
    user_id,
    window_started_at,
    request_count,
    updated_at
  )
  VALUES (
    v_action,
    p_user_id,
    v_now,
    0,
    v_now
  )
  ON CONFLICT (action, user_id) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.aurax_ai_rate_limits
  WHERE action = v_action
    AND user_id = p_user_id
  FOR UPDATE;

  v_expires_at := v_row.window_started_at + make_interval(secs => v_window);
  IF v_expires_at > v_now AND v_row.request_count >= v_max THEN
    v_retry_after := GREATEST(1, CEIL(EXTRACT(EPOCH FROM (v_expires_at - v_now)))::INTEGER);
    RETURN jsonb_build_object(
      'ok', true,
      'allowed', false,
      'retry_after_seconds', v_retry_after,
      'window_seconds', v_window,
      'max_requests', v_max
    );
  END IF;

  UPDATE public.aurax_ai_rate_limits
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
  WHERE action = v_action
    AND user_id = p_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'allowed', true,
    'retry_after_seconds', 0,
    'window_seconds', v_window,
    'max_requests', v_max
  );
END;
$$;

REVOKE ALL ON FUNCTION public.aurax_consume_ai_rate_limit(TEXT, UUID, INTEGER, INTEGER)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.aurax_consume_ai_rate_limit(TEXT, UUID, INTEGER, INTEGER)
  TO service_role;
