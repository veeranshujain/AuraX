# Security Summary

**Reviewed Files**: 14
**Issues Resolved**: 2

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unthrottled Public Form Intake (Data Deletion) | `supabase/functions/site-hub/index.ts` | 286 | `submit_deletion_request` accepted repeated anonymous submissions without rate-limit throttling before inserting into `data_deletion_requests`. | Medium | Fixed | Added per-IP and per-email SHA-256 bucket rate limiting (`del:` prefix, max 3 requests per 10 minutes via `aurax_consume_support_rate_limit`), returning HTTP `429` with `Retry-After` when exceeded. |
| Unthrottled Public Form Intake (Consultancy Enquiry) | `supabase/functions/site-hub/index.ts` | 424 | `submit_consultancy_enquiry` accepted repeated anonymous submissions without rate-limit throttling before inserting into `consultancy_enquiries`. | Medium | Fixed | Added per-IP and per-email SHA-256 bucket rate limiting (`enq:` prefix, max 3 requests per 10 minutes via `aurax_consume_support_rate_limit`), returning HTTP `429` with `Retry-After` when exceeded. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Order Payment Authorization (H1) | `supabase/functions/toropay/index.ts` | Payment confirmation and order approval run exclusively through authenticated server verification and `aurax_admin_decide_order_payment` with `service_role`-only execution grants. |
| Paid Deliverable & Consultancy Downloads | `supabase/functions/product-deliverable/index.ts`, `supabase/functions/site-hub/index.ts` | Ownership and `payment_status === 'paid'` are verified server-side (`resolveDeliverableDownload`, `download_consultancy_ebook`) before signing time-limited private storage URLs; chapter/TOC content remains gated. |
| Support Ticket Rate Limiting | `supabase/functions/product-deliverable/index.ts` | Public support ticket submissions enforce SHA-256 rate-limit buckets (`aurax_consume_support_rate_limit`) and return HTTP `429` when exceeded. |
| Admin Access & Privilege Boundaries | `supabase/functions/_shared/supabaseAdmin.ts`, `supabase/migrations/` | Admin mutations verify authenticated `is_admin()` membership server-side; internal RPC helpers restrict execution to `service_role`. |
| CMS Secret Isolation | `src/utils/supabaseClient.ts`, `supabase/functions/` | Public CMS payloads strip sensitive fields (such as gateway secrets and admin emails) before returning configuration to unauthenticated storefront visitors. |

---

## PoC Verification

### 1. Public Data Deletion Flooding Throttling

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Rate Limiting on Public Intake Action |
| Impact | Medium |
| Affected File | `supabase/functions/site-hub/index.ts:286-344` |
| Test Scenario | Sending 4 consecutive `POST` requests with `{"action":"submit_deletion_request","requesterName":"Test User","requesterEmail":"spam@example.com"}` from the same client IP or target email within a 600-second window. |

#### How It Was Fixed
Added SHA-256-hashed rate-limit buckets (`ip` and normalized `email`, prefixed with `del:`) checked via the existing `aurax_consume_support_rate_limit` database RPC before inserting into `data_deletion_requests`. If the quota lookup fails, the endpoint fails closed with HTTP `503`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request 4 arrives at `submit_deletion_request` in `supabase/functions/site-hub/index.ts:273` | Input format validated (`requesterName`, `requesterEmail`) |
| 2 | Reaches `buildSupportRateLimitBuckets` and `aurax_consume_support_rate_limit` check at lines `286-304` | Bucket counter increments to 4 against `p_max_requests: 3` |
| 3 | `rateObj.allowed !== true` triggers guard at lines `331-344` | **Handled Safely** — execution halts prior to `.insert()` and returns HTTP `429` with `Retry-After` header |

#### Conclusion
**Fix Verified** - Repeated anonymous or authenticated data-deletion submissions beyond 3 requests per 10 minutes are rejected with HTTP `429` before touching the database.

---

### 2. Public Consultancy Enquiry Flooding Throttling

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Rate Limiting on Public Enquiry Intake |
| Impact | Medium |
| Affected File | `supabase/functions/site-hub/index.ts:424-482` |
| Test Scenario | Sending 4 consecutive `POST` requests with `{"action":"submit_consultancy_enquiry","fullName":"Test User","email":"spam@example.com","topic":"Session","problemStatement":"Long enough enquiry text for test"}` within 600 seconds. |

#### How It Was Fixed
Added prefix-isolated (`enq:`) SHA-256 rate-limit buckets via `buildSupportRateLimitBuckets` and `aurax_consume_support_rate_limit` (`p_window_seconds: 600`, `p_max_requests: 3`) prior to inserting into `consultancy_enquiries`, with fail-closed `503` handling if the quota RPC errors.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Request 4 arrives at `submit_consultancy_enquiry` in `supabase/functions/site-hub/index.ts:385` | Input fields and date window validated |
| 2 | Reaches `buildSupportRateLimitBuckets` and `aurax_consume_support_rate_limit` check at lines `424-442` | `enq:`-prefixed bucket hits 4 against `p_max_requests: 3` |
| 3 | `rateObj.allowed !== true` triggers guard at lines `469-482` | **Handled Safely** — execution exits before `.insert()` and returns HTTP `429` with `Retry-After` header |

#### Conclusion
**Fix Verified** - Repeated consultancy enquiry submissions beyond the 3-per-10-minute window are blocked before database insertion while preserving independent quotas across support, deletion, and enquiry forms.
