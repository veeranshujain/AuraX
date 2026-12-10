import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import {
  DELIVERABLES_BUCKET,
  buildSupportRateLimitBuckets,
  isSafeConsultancyPath,
  normalizeSupportEmail,
  sha256Hex,
} from '../_shared/deliverablePolicy.ts';
import {
  getServiceClient,
  requireAuthenticatedUser,
  tryGetAuthenticatedUser,
} from '../_shared/supabaseAdmin.ts';

type HubAction =
  | 'get_counters'
  | 'track_event'
  | 'record_consent'
  | 'get_my_consent'
  | 'submit_deletion_request'
  | 'list_my_deletion_requests'
  | 'submit_consultancy_enquiry'
  | 'create_consultancy_booking'
  | 'list_my_consultancy_bookings'
  | 'download_consultancy_ebook';

const ALLOWED_ANALYTICS_EVENTS = new Set([
  'page_view',
  'product_view',
  'add_to_cart',
  'checkout_initiated',
]);

function generateHumanCode(prefix: string): string {
  const token = crypto.randomUUID().replace(/-/g, '').slice(0, 6).toUpperCase();
  return `${prefix}-${token}`;
}

function isFutureOrTodayDate(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return false;
  const parsed = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);
  // Allow -1 day UTC boundary across timezones and today + 365 days ahead (+1 day cushion)
  const minMs = todayUtc.getTime() - 24 * 60 * 60 * 1000;
  const maxMs = todayUtc.getTime() + 366 * 24 * 60 * 60 * 1000;
  return parsed.getTime() >= minMs && parsed.getTime() <= maxMs;
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const action = String(body.action || '') as HubAction;
  const serviceClient = getServiceClient();

  if (action === 'get_counters') {
    const [visitorsRes, purchasedRes] = await Promise.all([
      serviceClient.rpc('aurax_get_and_tick_counter', { p_counter_key: 'online_visitors' }),
      serviceClient.rpc('aurax_get_and_tick_counter', { p_counter_key: 'purchased_today' }),
    ]);

    if (visitorsRes.error || purchasedRes.error) {
      return jsonResponse(
        {
          ok: false,
          error:
            visitorsRes.error?.message ||
            purchasedRes.error?.message ||
            'Failed to load live counters.',
        },
        500,
        {},
        req,
      );
    }

    return jsonResponse(
      {
        ok: true,
        onlineVisitors: visitorsRes.data,
        purchasedToday: purchasedRes.data,
      },
      200,
      {},
      req,
    );
  }

  if (action === 'track_event') {
    const eventType = typeof body.eventType === 'string' ? body.eventType.trim() : '';
    const sessionToken = typeof body.sessionId === 'string' ? body.sessionId.trim() : '';
    const analyticsConsent = body.analyticsConsent === true;

    if (!analyticsConsent) {
      return jsonResponse({ ok: true, skipped: 'CONSENT_REQUIRED' }, 200, {}, req);
    }
    if (!ALLOWED_ANALYTICS_EVENTS.has(eventType)) {
      return jsonResponse({ error: 'Invalid analytics event type.' }, 400, {}, req);
    }
    if (!sessionToken || sessionToken.length < 6 || sessionToken.length > 160) {
      return jsonResponse({ error: 'Valid analytics session token is required.' }, 400, {}, req);
    }

    const authUser = await tryGetAuthenticatedUser(req);
    const sessionHash = await sha256Hex(`aurax-analytics-v1|${sessionToken}`);
    const productId =
      typeof body.productId === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.productId.trim())
        ? body.productId.trim()
        : null;
    const path =
      typeof body.path === 'string' && body.path.trim()
        ? body.path.trim().slice(0, 200)
        : '/';

    const { error: insertErr } = await serviceClient.from('analytics_events').insert({
      session_hash: sessionHash,
      customer_id: authUser?.user.id ?? null,
      event_type: eventType,
      product_id: productId,
      path,
    });

    if (insertErr) {
      return jsonResponse({ error: `Failed to log analytics event: ${insertErr.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true }, 200, {}, req);
  }

  if (action === 'record_consent') {
    const visitorId = typeof body.visitorId === 'string' ? body.visitorId.trim() : '';
    if (!visitorId || visitorId.length < 6 || visitorId.length > 160) {
      return jsonResponse({ error: 'Valid visitorId is required.' }, 400, {}, req);
    }
    const authUser = await tryGetAuthenticatedUser(req);
    const visitorHash = await sha256Hex(`aurax-consent-v1|${visitorId}`);
    const analytics = body.analytics === true;
    const marketing = body.marketing === true;
    const consentVersion =
      typeof body.consentVersion === 'string' && body.consentVersion.trim()
        ? body.consentVersion.trim().slice(0, 40)
        : '2026-12-08';

    const nowIso = new Date().toISOString();
    if (authUser?.user.id) {
      const { data: existing } = await serviceClient
        .from('privacy_consent_records')
        .select('id')
        .eq('customer_id', authUser.user.id)
        .maybeSingle();

      if (existing?.id) {
        const { data, error } = await serviceClient
          .from('privacy_consent_records')
          .update({
            visitor_hash: visitorHash,
            essential: true,
            analytics,
            marketing,
            consent_version: consentVersion,
            updated_at: nowIso,
          })
          .eq('id', existing.id)
          .select('*')
          .single();
        if (error) {
          return jsonResponse({ error: `Failed to update consent record: ${error.message}` }, 500, {}, req);
        }
        return jsonResponse({ ok: true, record: data }, 200, {}, req);
      }

      const { data, error } = await serviceClient
        .from('privacy_consent_records')
        .insert({
          customer_id: authUser.user.id,
          visitor_hash: visitorHash,
          essential: true,
          analytics,
          marketing,
          consent_version: consentVersion,
          updated_at: nowIso,
        })
        .select('*')
        .single();
      if (error) {
        return jsonResponse({ error: `Failed to save consent record: ${error.message}` }, 500, {}, req);
      }
      return jsonResponse({ ok: true, record: data }, 200, {}, req);
    }

    const { data: existingAnon } = await serviceClient
      .from('privacy_consent_records')
      .select('id')
      .is('customer_id', null)
      .eq('visitor_hash', visitorHash)
      .maybeSingle();

    if (existingAnon?.id) {
      const { data, error } = await serviceClient
        .from('privacy_consent_records')
        .update({
          essential: true,
          analytics,
          marketing,
          consent_version: consentVersion,
          updated_at: nowIso,
        })
        .eq('id', existingAnon.id)
        .select('*')
        .single();
      if (error) {
        return jsonResponse({ error: `Failed to update consent record: ${error.message}` }, 500, {}, req);
      }
      return jsonResponse({ ok: true, record: data }, 200, {}, req);
    }

    const { data, error } = await serviceClient
      .from('privacy_consent_records')
      .insert({
        customer_id: null,
        visitor_hash: visitorHash,
        essential: true,
        analytics,
        marketing,
        consent_version: consentVersion,
        updated_at: nowIso,
      })
      .select('*')
      .single();
    if (error) {
      return jsonResponse({ error: `Failed to save consent record: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, record: data }, 200, {}, req);
  }

  if (action === 'get_my_consent') {
    const authUser = await tryGetAuthenticatedUser(req);
    const visitorId = typeof body.visitorId === 'string' ? body.visitorId.trim() : '';
    if (authUser?.user.id) {
      const { data } = await serviceClient
        .from('privacy_consent_records')
        .select('*')
        .eq('customer_id', authUser.user.id)
        .maybeSingle();
      if (data) return jsonResponse({ ok: true, record: data }, 200, {}, req);
    }
    if (visitorId && visitorId.length >= 6) {
      const visitorHash = await sha256Hex(`aurax-consent-v1|${visitorId}`);
      const { data } = await serviceClient
        .from('privacy_consent_records')
        .select('*')
        .is('customer_id', null)
        .eq('visitor_hash', visitorHash)
        .maybeSingle();
      return jsonResponse({ ok: true, record: data || null }, 200, {}, req);
    }
    return jsonResponse({ ok: true, record: null }, 200, {}, req);
  }

  if (action === 'submit_deletion_request') {
    const authUser = await tryGetAuthenticatedUser(req);
    const requesterName = typeof body.requesterName === 'string' ? body.requesterName.trim() : '';
    const requesterEmail = normalizeSupportEmail(body.requesterEmail || authUser?.user.email || '');
    const reason = typeof body.reason === 'string' ? body.reason.trim().slice(0, 1500) : '';

    if (!requesterName || requesterName.length > 120) {
      return jsonResponse({ error: 'Your full name is required (max 120 characters).' }, 400, {}, req);
    }
    if (!requesterEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(requesterEmail)) {
      return jsonResponse({ error: 'A valid email address is required.' }, 400, {}, req);
    }

    const rawBuckets = await buildSupportRateLimitBuckets({
      normalizedEmail: requesterEmail,
      userId: authUser?.user.id ?? null,
      headers: req.headers,
      getEnv: (name) => Deno.env.get(name),
    });
    const scopedBuckets = rawBuckets.map((b) => ({
      scope: b.scope,
      identifier_hash: `del:${b.identifier_hash}`,
    }));

    const { data: rateRes, error: rateErr } = await serviceClient.rpc(
      'aurax_consume_support_rate_limit',
      {
        p_buckets: scopedBuckets,
        p_window_seconds: 600,
        p_max_requests: 3,
      },
    );

    if (rateErr) {
      console.error('[site-hub] deletion_rate_limit_rpc', rateErr.code || rateErr.message);
      return jsonResponse(
        { error: 'Request protection is temporarily unavailable. Please try again later.' },
        503,
        {},
        req,
      );
    }

    const rateObj = (rateRes || {}) as {
      ok?: boolean;
      allowed?: boolean;
      status?: number;
      retry_after_seconds?: number;
      error?: string;
    };
    if (!rateObj.ok) {
      return jsonResponse(
        { error: rateObj.error || 'Unable to validate request quota.' },
        typeof rateObj.status === 'number' ? rateObj.status : 500,
        {},
        req,
      );
    }
    if (rateObj.allowed !== true) {
      const retryAfter = Math.max(1, Number(rateObj.retry_after_seconds || 600));
      return jsonResponse(
        {
          error: `Too many deletion requests submitted recently. Please wait ${Math.ceil(
            retryAfter / 60,
          )} minute(s) before trying again.`,
          retryAfterSeconds: retryAfter,
        },
        429,
        { 'Retry-After': String(retryAfter) },
        req,
      );
    }

    const requestCode = generateHumanCode('DEL');
    const { data, error } = await serviceClient
      .from('data_deletion_requests')
      .insert({
        request_code: requestCode,
        customer_id: authUser?.user.id ?? null,
        requester_email: requesterEmail,
        requester_name: requesterName,
        reason: reason || null,
        status: 'pending',
      })
      .select('*')
      .single();

    if (error) {
      return jsonResponse({ error: `Failed to submit deletion request: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, request: data }, 200, {}, req);
  }

  if (action === 'list_my_deletion_requests') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }
    const { data, error } = await serviceClient
      .from('data_deletion_requests')
      .select('*')
      .eq('customer_id', authResult.user.id)
      .order('created_at', { ascending: false })
      .limit(20);

    if (error) {
      return jsonResponse({ error: `Failed to load deletion requests: ${error.message}` }, 500, {}, req);
    }
    return jsonResponse({ ok: true, requests: data || [] }, 200, {}, req);
  }

  if (action === 'submit_consultancy_enquiry') {
    const authUser = await tryGetAuthenticatedUser(req);
    const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
    const email = normalizeSupportEmail(body.email || authUser?.user.email || '');
    const phoneOptional =
      typeof body.phoneOptional === 'string' ? body.phoneOptional.trim().slice(0, 40) : '';
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const problemStatement =
      typeof body.problemStatement === 'string' ? body.problemStatement.trim() : '';
    const preferredDate =
      typeof body.preferredDate === 'string' && body.preferredDate.trim()
        ? body.preferredDate.trim()
        : null;
    const preferredSlot =
      typeof body.preferredSlot === 'string' && body.preferredSlot.trim()
        ? body.preferredSlot.trim().slice(0, 80)
        : null;

    if (!fullName || fullName.length > 120) {
      return jsonResponse({ error: 'Full name is required (1–120 characters).' }, 400, {}, req);
    }
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: 'Valid email address is required.' }, 400, {}, req);
    }
    if (!topic || topic.length > 200) {
      return jsonResponse({ error: 'Consultancy topic is required (1–200 characters).' }, 400, {}, req);
    }
    if (problemStatement.length < 10 || problemStatement.length > 4000) {
      return jsonResponse(
        { error: 'Please describe your personal problem or question (10–4000 characters).' },
        400,
        {},
        req,
      );
    }
    if (preferredDate && !isFutureOrTodayDate(preferredDate)) {
      return jsonResponse({ error: 'Preferred date must be today or an upcoming date.' }, 400, {}, req);
    }

    const rawBuckets = await buildSupportRateLimitBuckets({
      normalizedEmail: email,
      userId: authUser?.user.id ?? null,
      headers: req.headers,
      getEnv: (name) => Deno.env.get(name),
    });
    const scopedBuckets = rawBuckets.map((b) => ({
      scope: b.scope,
      identifier_hash: `enq:${b.identifier_hash}`,
    }));

    const { data: rateRes, error: rateErr } = await serviceClient.rpc(
      'aurax_consume_support_rate_limit',
      {
        p_buckets: scopedBuckets,
        p_window_seconds: 600,
        p_max_requests: 3,
      },
    );

    if (rateErr) {
      console.error('[site-hub] enquiry_rate_limit_rpc', rateErr.code || rateErr.message);
      return jsonResponse(
        { error: 'Enquiry protection is temporarily unavailable. Please try again later.' },
        503,
        {},
        req,
      );
    }

    const rateObj = (rateRes || {}) as {
      ok?: boolean;
      allowed?: boolean;
      status?: number;
      retry_after_seconds?: number;
      error?: string;
    };
    if (!rateObj.ok) {
      return jsonResponse(
        { error: rateObj.error || 'Unable to validate enquiry quota.' },
        typeof rateObj.status === 'number' ? rateObj.status : 500,
        {},
        req,
      );
    }
    if (rateObj.allowed !== true) {
      const retryAfter = Math.max(1, Number(rateObj.retry_after_seconds || 600));
      return jsonResponse(
        {
          error: `Too many consultancy enquiries submitted recently. Please wait ${Math.ceil(
            retryAfter / 60,
          )} minute(s) before trying again.`,
          retryAfterSeconds: retryAfter,
        },
        429,
        { 'Retry-After': String(retryAfter) },
        req,
      );
    }

    const { data, error } = await serviceClient
      .from('consultancy_enquiries')
      .insert({
        customer_id: authUser?.user.id ?? null,
        full_name: fullName,
        email,
        phone_optional: phoneOptional || null,
        topic,
        problem_statement: problemStatement,
        preferred_date: preferredDate,
        preferred_slot: preferredSlot,
        status: 'open',
      })
      .select('*')
      .single();

    if (error) {
      return jsonResponse({ error: `Failed to submit consultancy enquiry: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, enquiry: data }, 200, {}, req);
  }

  if (action === 'create_consultancy_booking') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }

    const customerName =
      typeof body.customerName === 'string' && body.customerName.trim()
        ? body.customerName.trim().slice(0, 120)
        : typeof authResult.user.user_metadata?.full_name === 'string' &&
            authResult.user.user_metadata.full_name.trim()
          ? authResult.user.user_metadata.full_name.trim().slice(0, 120)
          : authResult.user.email?.split('@')[0] || 'AuraX Member';
    const customerEmail = normalizeSupportEmail(authResult.user.email || body.customerEmail);
    const topic = typeof body.topic === 'string' ? body.topic.trim() : '';
    const problemStatement =
      typeof body.problemStatement === 'string' ? body.problemStatement.trim() : '';
    const sessionDate = typeof body.sessionDate === 'string' ? body.sessionDate.trim() : '';
    const sessionSlot = typeof body.sessionSlot === 'string' ? body.sessionSlot.trim() : '';

    if (!customerEmail) {
      return jsonResponse({ error: 'Verified account email is required.' }, 400, {}, req);
    }
    if (!topic || topic.length > 200) {
      return jsonResponse({ error: 'Session topic is required.' }, 400, {}, req);
    }
    if (problemStatement.length < 10 || problemStatement.length > 4000) {
      return jsonResponse(
        { error: 'Please outline your goal or problem (10–4000 characters).' },
        400,
        {},
        req,
      );
    }
    if (!isFutureOrTodayDate(sessionDate)) {
      return jsonResponse({ error: 'Please select a valid upcoming session date.' }, 400, {}, req);
    }
    if (!sessionSlot || sessionSlot.length > 80) {
      return jsonResponse({ error: 'Please choose an available session time slot.' }, 400, {}, req);
    }

    // Read authoritative fee, duration, and instructions from aurax_cms_state if configured
    let authoritativeFeeInr = 499;
    let authoritativeDuration = 45;
    let defaultInstructions =
      'Complete test payment and share your payment reference or await admin confirmation. Your session confirmation and private personalized ebook will unlock inside Library -> 1:1 Consultancy.';
    let bookingOpen = true;
    try {
      const { data: cmsRow } = await serviceClient
        .from('aurax_cms_state')
        .select('payload')
        .eq('id', 'live')
        .maybeSingle();
      const consultancy = (
        cmsRow?.payload as { siteContent?: { consultancy?: Record<string, unknown> } } | undefined
      )?.siteContent?.consultancy;
      if (consultancy && typeof consultancy === 'object') {
        if (consultancy.enabled === false) bookingOpen = false;
        const parsedFee = Number(consultancy.feeInr);
        if (Number.isFinite(parsedFee) && parsedFee >= 0) authoritativeFeeInr = parsedFee;
        const parsedDur = Number(consultancy.durationMinutes);
        if (Number.isFinite(parsedDur) && parsedDur >= 15 && parsedDur <= 240) {
          authoritativeDuration = Math.round(parsedDur);
        }
        if (typeof consultancy.instructions === 'string' && consultancy.instructions.trim()) {
          defaultInstructions = consultancy.instructions.trim();
        }
      }
    } catch {
      // keep safe defaults
    }

    if (!bookingOpen) {
      return jsonResponse({ error: '1:1 Personal Consultancy bookings are currently paused.' }, 409, {}, req);
    }

    // Prevent accidental duplicate submissions for the same customer, date, and preferred time
    const { data: existingDuplicate } = await serviceClient
      .from('consultancy_bookings')
      .select('id, booking_code, session_status')
      .eq('customer_id', authResult.user.id)
      .eq('session_date', sessionDate)
      .eq('session_slot', sessionSlot)
      .in('session_status', ['pending', 'confirmed'])
      .limit(1)
      .maybeSingle();

    if (existingDuplicate) {
      return jsonResponse(
        {
          error: `A booking request (${existingDuplicate.booking_code}) for this preferred date and time has already been submitted under your account.`,
        },
        409,
        {},
        req,
      );
    }

    const bookingCode = generateHumanCode('CON');
    const paymentReference =
      typeof body.paymentReference === 'string' && body.paymentReference.trim()
        ? body.paymentReference.trim().slice(0, 120)
        : null;

    const { data, error } = await serviceClient
      .from('consultancy_bookings')
      .insert({
        booking_code: bookingCode,
        customer_id: authResult.user.id,
        customer_name: customerName,
        customer_email: customerEmail,
        topic,
        problem_statement: problemStatement,
        session_date: sessionDate,
        session_slot: sessionSlot,
        duration_minutes: authoritativeDuration,
        fee_inr: authoritativeFeeInr,
        payment_status: 'pending',
        payment_reference: paymentReference,
        session_status: 'pending',
        session_instructions: defaultInstructions,
        ebook_delivery_status: 'pending',
      })
      .select('*')
      .single();

    if (error) {
      return jsonResponse({ error: `Failed to create consultancy booking: ${error.message}` }, 500, {}, req);
    }

    return jsonResponse({ ok: true, booking: data }, 200, {}, req);
  }

  if (action === 'list_my_consultancy_bookings') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }

    const [{ data: bookings, error: bookErr }, { data: enquiries, error: enqErr }] = await Promise.all([
      serviceClient
        .from('consultancy_bookings')
        .select(
          'id, booking_code, customer_id, customer_name, customer_email, topic, problem_statement, session_date, session_slot, duration_minutes, fee_inr, payment_status, payment_reference, session_status, session_instructions, ebook_file_name, ebook_mime_type, ebook_file_size_bytes, ebook_delivery_status, created_at, updated_at',
        )
        .eq('customer_id', authResult.user.id)
        .order('created_at', { ascending: false })
        .limit(50),
      serviceClient
        .from('consultancy_enquiries')
        .select('id, full_name, email, topic, problem_statement, preferred_date, preferred_slot, status, created_at')
        .eq('customer_id', authResult.user.id)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    if (bookErr || enqErr) {
      return jsonResponse(
        { error: bookErr?.message || enqErr?.message || 'Failed to load consultancy records.' },
        500,
        {},
        req,
      );
    }

    return jsonResponse(
      {
        ok: true,
        bookings: bookings || [],
        enquiries: enquiries || [],
      },
      200,
      {},
      req,
    );
  }

  if (action === 'download_consultancy_ebook') {
    const authResult = await requireAuthenticatedUser(req);
    if ('error' in authResult) {
      return jsonResponse({ error: authResult.error }, authResult.status, {}, req);
    }

    const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : '';
    if (!/^[0-9a-f-]{36}$/i.test(bookingId)) {
      return jsonResponse({ error: 'Valid bookingId is required.' }, 400, {}, req);
    }

    const { data: booking, error: fetchErr } = await serviceClient
      .from('consultancy_bookings')
      .select('*')
      .eq('id', bookingId)
      .maybeSingle();

    if (fetchErr || !booking) {
      return jsonResponse({ error: 'Consultancy booking not found.' }, 404, {}, req);
    }

    // STRICT OWNER CHECK: never permit accessing another customer's personalized ebook
    if (booking.customer_id !== authResult.user.id) {
      return jsonResponse({ error: 'You are not authorized to access this personalized ebook.' }, 403, {}, req);
    }

    if (booking.payment_status !== 'paid') {
      return jsonResponse(
        { error: 'Personalized ebook download unlocks once payment for this 1:1 session is verified.' },
        403,
        {},
        req,
      );
    }

    const rawPath = typeof booking.ebook_storage_path === 'string' ? booking.ebook_storage_path.trim() : '';
    const bucket =
      typeof booking.ebook_storage_bucket === 'string' && booking.ebook_storage_bucket.trim()
        ? booking.ebook_storage_bucket.trim()
        : DELIVERABLES_BUCKET;

    if (!rawPath || bucket !== DELIVERABLES_BUCKET || !isSafeConsultancyPath(rawPath)) {
      return jsonResponse(
        { error: 'Your personalized ebook has not been uploaded yet or its private path is invalid.' },
        404,
        {},
        req,
      );
    }

    const downloadName = booking.ebook_file_name || `AuraX-Consultancy-${booking.booking_code}.pdf`;
    const { data: signed, error: signErr } = await serviceClient.storage
      .from(bucket)
      .createSignedUrl(rawPath, 120, { download: downloadName });

    if (signErr || !signed?.signedUrl) {
      return jsonResponse(
        { error: `Could not generate private download link: ${signErr?.message || 'Storage error'}` },
        500,
        {},
        req,
      );
    }

    // Mark delivery status as 'delivered' when owner pulls the file cleanly
    if (booking.ebook_delivery_status === 'ready') {
      await serviceClient
        .from('consultancy_bookings')
        .update({ ebook_delivery_status: 'delivered', updated_at: new Date().toISOString() })
        .eq('id', booking.id)
        .eq('customer_id', authResult.user.id);
    }

    return jsonResponse(
      {
        ok: true,
        signedDownloadUrl: signed.signedUrl,
        fileName: downloadName,
        mimeType: booking.ebook_mime_type || 'application/pdf',
      },
      200,
      {},
      req,
    );
  }

  return jsonResponse({ error: 'Unsupported site-hub action.' }, 400, {}, req);
});
