import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { handleCorsOptions, jsonResponse } from '../_shared/cors.ts';
import { getServiceClient, requireAuthenticatedUser } from '../_shared/supabaseAdmin.ts';
import {
  computeAuthoritativeOrderPricing,
  computeExpectedCashbackInr,
  isValidUpiId,
  loadLiveCmsProducts,
  resolveSafePaymentUrl,
  type RequestedCartItem,
} from '../_shared/pricing.ts';

function generateOrderId(): string {
  const ts = Date.now().toString(36).toUpperCase().slice(-5);
  const bytes = new Uint8Array(2);
  crypto.getRandomValues(bytes);
  const rnd = String(((bytes[0] << 8) | bytes[1]) % 9000 + 1000);
  return `ORD-${ts}${rnd}`;
}

interface CashbackCouponRow {
  id: string;
  code: string;
  cashback_percent: number;
  max_redemptions: number;
  successful_redemptions: number;
  min_purchase_inr: number;
  expires_at: string | null;
  one_per_customer: boolean;
  enabled: boolean;
  description: string | null;
}

type CouponValidationResult =
  | {
      valid: true;
      coupon: CashbackCouponRow;
      cashbackPercent: number;
      expectedCashbackInr: number;
    }
  | {
      valid: false;
      reason: string;
    };

async function validateCouponForCustomer(
  serviceClient: SupabaseClient,
  rawCouponCode: string,
  customerId: string,
  finalAmountInr: number,
): Promise<CouponValidationResult> {
  const normalizedCode = rawCouponCode.trim().toUpperCase();
  if (!normalizedCode || normalizedCode.length > 40) {
    return { valid: false, reason: 'Please enter a valid coupon code.' };
  }

  const { data: rows, error } = await serviceClient
    .from('cashback_coupons')
    .select('*')
    .ilike('code', normalizedCode)
    .limit(5);

  if (error) {
    return { valid: false, reason: `Unable to validate coupon: ${error.message}` };
  }

  const coupon = (rows || []).find(
    (r) => typeof r.code === 'string' && r.code.trim().toUpperCase() === normalizedCode,
  ) as CashbackCouponRow | undefined;

  if (!coupon) {
    return { valid: false, reason: `Coupon "${normalizedCode}" was not found.` };
  }

  if (!coupon.enabled) {
    return { valid: false, reason: `Coupon "${coupon.code}" is currently disabled.` };
  }

  if (coupon.expires_at && new Date(coupon.expires_at).getTime() <= Date.now()) {
    return { valid: false, reason: `Coupon "${coupon.code}" has expired.` };
  }

  if (Number(coupon.successful_redemptions) >= Number(coupon.max_redemptions)) {
    return { valid: false, reason: `Coupon "${coupon.code}" has reached its maximum redemption limit.` };
  }

  const minPurchase = Number(coupon.min_purchase_inr || 0);
  if (finalAmountInr < minPurchase) {
    return {
      valid: false,
      reason: `Coupon "${coupon.code}" requires a minimum purchase of ₹${Math.round(minPurchase).toLocaleString('en-IN')}.`,
    };
  }

  if (coupon.one_per_customer) {
    const { data: existingRedemptions } = await serviceClient
      .from('order_cashback_redemptions')
      .select('order_id, cashback_status')
      .eq('coupon_id', coupon.id)
      .eq('customer_id', customerId)
      .neq('cashback_status', 'cancelled')
      .limit(20);

    const candidateOrderIds = (existingRedemptions || [])
      .map((r) => r.order_id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);

    if (candidateOrderIds.length > 0) {
      const { data: activeOrders } = await serviceClient
        .from('orders')
        .select('id, payment_status')
        .in('id', candidateOrderIds)
        .in('payment_status', ['pending', 'paid']);

      if (activeOrders && activeOrders.length > 0) {
        const hasPaid = activeOrders.some((o) => o.payment_status === 'paid');
        return {
          valid: false,
          reason: hasPaid
            ? `You have already redeemed coupon "${coupon.code}" (limit 1 per customer).`
            : `You already have a pending order using coupon "${coupon.code}" (limit 1 per customer).`,
        };
      }
    }
  }

  const cashbackPercent = Number(coupon.cashback_percent);
  const expectedCashbackInr = computeExpectedCashbackInr(finalAmountInr, cashbackPercent);

  return {
    valid: true,
    coupon,
    cashbackPercent,
    expectedCashbackInr,
  };
}

Deno.serve(async (req: Request) => {
  const corsRes = handleCorsOptions(req);
  if (corsRes) return corsRes;

  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed.' }, 405, {}, req);
  }

  const auth = await requireAuthenticatedUser(req);
  if ('error' in auth) {
    return jsonResponse({ error: auth.error }, auth.status, {}, req);
  }

  let body: {
    action?: 'create_order' | 'validate_coupon';
    items?: RequestedCartItem[];
    customerName?: string;
    customerEmail?: string;
    idempotencyKey?: string;
    couponCode?: string;
    upiId?: string;
  };
  try {
    body = await req.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON request body.' }, 400, {}, req);
  }

  const action = body.action || 'create_order';
  const serviceClient = getServiceClient();

  if (action === 'validate_coupon') {
    const rawCode = typeof body.couponCode === 'string' ? body.couponCode.trim() : '';
    if (!rawCode) {
      return jsonResponse({ ok: true, valid: false, reason: 'Please enter a coupon code.' }, 200, {}, req);
    }
    try {
      const cmsProducts = await loadLiveCmsProducts(serviceClient);
      const pricing = computeAuthoritativeOrderPricing(cmsProducts, body.items || []);
      const result = await validateCouponForCustomer(
        serviceClient,
        rawCode,
        auth.user.id,
        pricing.finalAmountInr,
      );
      if (!result.valid) {
        return jsonResponse({ ok: true, valid: false, reason: result.reason }, 200, {}, req);
      }
      return jsonResponse(
        {
          ok: true,
          valid: true,
          coupon: {
            id: result.coupon.id,
            code: result.coupon.code,
            cashbackPercent: result.cashbackPercent,
            minPurchaseInr: Number(result.coupon.min_purchase_inr || 0),
            expiresAt: result.coupon.expires_at,
            description: result.coupon.description,
            expectedCashbackInr: result.expectedCashbackInr,
            finalAmountInr: pricing.finalAmountInr,
          },
        },
        200,
        {},
        req,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to validate coupon right now.';
      return jsonResponse({ ok: true, valid: false, reason: message }, 200, {}, req);
    }
  }

  const customerName =
    typeof body.customerName === 'string' && body.customerName.trim().length >= 2
      ? body.customerName.trim()
      : (auth.user.user_metadata?.full_name as string | undefined)?.trim() ||
        auth.user.email?.split('@')[0] ||
        'AuraX Customer';

  const customerEmail =
    typeof body.customerEmail === 'string' && body.customerEmail.includes('@')
      ? body.customerEmail.trim()
      : auth.user.email || '';

  if (!customerEmail || !customerEmail.includes('@')) {
    return jsonResponse({ error: 'A valid customer email is required for checkout.' }, 400, {}, req);
  }

  const rawCouponCode = typeof body.couponCode === 'string' ? body.couponCode.trim().toUpperCase() : '';
  const rawUpiId = typeof body.upiId === 'string' ? body.upiId.trim() : '';

  if (rawCouponCode && !isValidUpiId(rawUpiId)) {
    return jsonResponse(
      {
        error:
          'Please enter a valid UPI ID (example: name@okaxis) to receive your post-purchase cashback.',
      },
      400,
      {},
      req,
    );
  }

  if (rawUpiId && !isValidUpiId(rawUpiId)) {
    return jsonResponse(
      { error: 'The UPI ID format is invalid. Use format like name@bank.' },
      400,
      {},
      req,
    );
  }

  const idempotencyKey =
    typeof body.idempotencyKey === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(body.idempotencyKey.trim())
      ? body.idempotencyKey.trim()
      : null;

  try {
    if (idempotencyKey) {
      const { data: matchingAudits } = await serviceClient
        .from('order_audit_logs')
        .select('order_id')
        .eq('actor_type', 'customer')
        .contains('details', { idempotency_key: idempotencyKey })
        .order('created_at', { ascending: false })
        .limit(10);

      const candidateOrderIds = Array.from(
        new Set(
          (matchingAudits || [])
            .map((row) => row.order_id)
            .filter((id): id is string => typeof id === 'string' && id.length > 0),
        ),
      );

      if (candidateOrderIds.length > 0) {
        const { data: existingOrder } = await serviceClient
          .from('orders')
          .select('*')
          .in('id', candidateOrderIds)
          .eq('customer_id', auth.user.id)
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (existingOrder) {
          const [{ data: existingItems }, { data: existingRedemption }] = await Promise.all([
            serviceClient.from('order_items').select('*').eq('order_id', existingOrder.id),
            serviceClient
              .from('order_cashback_redemptions')
              .select('*')
              .eq('order_id', existingOrder.id)
              .maybeSingle(),
          ]);

          let paymentUrl: string | null = null;
          let paymentUrlError: string | null = null;
          if (existingOrder.payment_status === 'pending') {
            try {
              const cmsProducts = await loadLiveCmsProducts(serviceClient);
              const prod = cmsProducts.find((p) => p.id === existingOrder.product_id);
              const resolved = resolveSafePaymentUrl(prod?.toropayPaymentLink);
              paymentUrl = resolved.paymentUrl;
              paymentUrlError = resolved.paymentUrlError;
            } catch {
              paymentUrl = null;
              paymentUrlError =
                'Payment link status could not be verified right now. Your order remains saved as Pending and has not been paid.';
            }
          } else if (existingOrder.payment_status !== 'paid') {
            paymentUrlError = `This order is currently "${existingOrder.payment_status}" and is not awaiting payment.`;
          }

          return jsonResponse(
            {
              ok: true,
              idempotent: true,
              order: existingOrder,
              items: existingItems || [],
              cashbackRedemption: existingRedemption || null,
              paymentUrl,
              paymentUrlError,
            },
            200,
            {},
            req,
          );
        }
      }
    }

    const cmsProducts = await loadLiveCmsProducts(serviceClient);
    const pricing = computeAuthoritativeOrderPricing(cmsProducts, body.items || []);

    let validatedCoupon: Extract<CouponValidationResult, { valid: true }> | null = null;
    if (rawCouponCode) {
      const couponCheck = await validateCouponForCustomer(
        serviceClient,
        rawCouponCode,
        auth.user.id,
        pricing.finalAmountInr,
      );
      if (!couponCheck.valid) {
        return jsonResponse({ ok: false, error: couponCheck.reason }, 400, {}, req);
      }
      validatedCoupon = couponCheck;
    }

    // Best-effort ensure customer_profiles row exists (without inventing historical login timestamps)
    try {
      await serviceClient
        .from('customer_profiles')
        .upsert(
          {
            user_id: auth.user.id,
            email: customerEmail.toLowerCase(),
            full_name: customerName,
            status: auth.user.email_confirmed_at ? 'active' : 'pending_confirmation',
            registered_at: auth.user.created_at || new Date().toISOString(),
          },
          { onConflict: 'user_id', ignoreDuplicates: true },
        );
    } catch {
      // Non-fatal if migration hasn't run yet
    }

    const orderId = generateOrderId();

    const { data: insertedOrder, error: insertOrderErr } = await serviceClient
      .from('orders')
      .insert({
        id: orderId,
        customer_id: auth.user.id,
        customer_name: customerName,
        customer_email: customerEmail,
        product_id: pricing.primaryProductId,
        product_title: pricing.primaryProductTitle,
        quantity: pricing.totalQuantity,
        original_price: pricing.originalPriceInr,
        discount: pricing.discountInr,
        final_amount: pricing.finalAmountInr,
        currency: pricing.currency,
        payment_provider: pricing.paymentUrl ? 'toropay' : 'manual',
        payment_mode: 'test',
        checkout_url: pricing.paymentUrl,
        payment_status: 'pending',
      })
      .select('*')
      .single();

    if (insertOrderErr || !insertedOrder) {
      return jsonResponse(
        { ok: false, error: `Failed to save order: ${insertOrderErr?.message || 'Unknown error'}` },
        500,
        {},
        req,
      );
    }

    const { data: insertedItems, error: itemsErr } = await serviceClient
      .from('order_items')
      .insert(
        pricing.items.map((item) => ({
          order_id: orderId,
          product_id: item.productId,
          product_title: item.productTitle,
          quantity: item.quantity,
          original_unit_price: item.originalUnitPriceInr,
          discount_percent: item.discountPercent,
          final_unit_price: item.finalUnitPriceInr,
          line_total: item.lineTotalInr,
        })),
      )
      .select('*');

    if (itemsErr || !insertedItems || insertedItems.length !== pricing.items.length) {
      await serviceClient.from('order_items').delete().eq('order_id', orderId);
      await serviceClient.from('orders').delete().eq('id', orderId);
      return jsonResponse(
        {
          ok: false,
          error: `Failed to save order line items: ${itemsErr?.message || 'Incomplete item write.'}`,
        },
        500,
        {},
        req,
      );
    }

    let insertedRedemption: Record<string, unknown> | null = null;
    if (validatedCoupon) {
      const { data: redemptionRow, error: redemptionErr } = await serviceClient
        .from('order_cashback_redemptions')
        .insert({
          order_id: orderId,
          coupon_id: validatedCoupon.coupon.id,
          coupon_code: validatedCoupon.coupon.code,
          customer_id: auth.user.id,
          upi_id: rawUpiId,
          paid_amount_inr: pricing.finalAmountInr,
          cashback_percent: validatedCoupon.cashbackPercent,
          cashback_amount_inr: validatedCoupon.expectedCashbackInr,
          cashback_status: 'pending',
        })
        .select('*')
        .single();

      if (redemptionErr || !redemptionRow) {
        await serviceClient.from('order_items').delete().eq('order_id', orderId);
        await serviceClient.from('orders').delete().eq('id', orderId);
        return jsonResponse(
          {
            ok: false,
            error: `Failed to attach cashback coupon: ${redemptionErr?.message || 'Database error'}`,
          },
          500,
          {},
          req,
        );
      }
      insertedRedemption = redemptionRow;
    }

    const { error: auditErr } = await serviceClient.from('order_audit_logs').insert({
      order_id: orderId,
      actor_type: 'customer',
      actor_id: auth.user.email || auth.user.id,
      action: 'order_created_pending_confirmation',
      previous_status: null,
      new_status: 'pending',
      details: {
        customer_id: auth.user.id,
        idempotency_key: idempotencyKey,
        original_price_inr: pricing.originalPriceInr,
        discount_inr: pricing.discountInr,
        final_amount_inr: pricing.finalAmountInr,
        item_count: pricing.items.length,
        has_payment_link: Boolean(pricing.paymentUrl),
        payment_url_error: pricing.paymentUrlError,
        cashback_coupon_code: validatedCoupon ? validatedCoupon.coupon.code : null,
        expected_cashback_inr: validatedCoupon ? validatedCoupon.expectedCashbackInr : null,
      },
    });

    if (auditErr) {
      await serviceClient.from('order_cashback_redemptions').delete().eq('order_id', orderId);
      await serviceClient.from('order_items').delete().eq('order_id', orderId);
      await serviceClient.from('orders').delete().eq('id', orderId);
      return jsonResponse(
        { ok: false, error: `Failed to record order audit log: ${auditErr.message}` },
        500,
        {},
        req,
      );
    }

    return jsonResponse(
      {
        ok: true,
        order: insertedOrder,
        items: insertedItems,
        cashbackRedemption: insertedRedemption,
        paymentUrl: pricing.paymentUrl,
        paymentUrlError: pricing.paymentUrlError,
      },
      200,
      {},
      req,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected checkout error.';
    return jsonResponse({ ok: false, error: message }, 400, {}, req);
  }
});
