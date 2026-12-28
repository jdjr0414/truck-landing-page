/**
 * POST /api/lead  ->  https://jyni.io/api/inbound/website
 *
 * The same CRM intake axiantpartners.com uses (axiant-partners/netlify/functions/
 * apply.mjs). The CRM route authenticates with `x-intake-key`, so the key must
 * live server-side: in browser JS it would be public, and the CRM sets no CORS
 * headers, so a direct browser POST would be blocked anyway. Hence this relay:
 * browser -> this Worker (same origin) -> CRM, server to server.
 *
 * SAFE BEFORE THE SECRET EXISTS. With CRM_INTAKE_SHARED_KEY unset this answers
 * 503 and does nothing else. The form never waits on this call: lead-crm.js sends
 * it alongside the site's existing Formspree submission, which stays the backup
 * (the role Netlify Forms plays on Axiant), so no lead is lost if the CRM or the
 * key is missing.
 *
 * KEEP THIS FILE IDENTICAL across the six landing-site repos. Per-site values
 * (abbr, domain, allowed hosts) are passed in by the entry file as `site`.
 */

export const CRM_ENDPOINT = "https://jyni.io/api/inbound/website";

/** The CRM accepts these (plus match_partial, which these sites never send). */
const FORM_TYPES = new Set(["loan_app", "contact", "front_page"]);

const MAX_BODY_BYTES = 32 * 1024;
const CRM_TIMEOUT_MS = 25_000; // the CRM route allows 30s; give up first

/** String fields forwarded as-is (trimmed, clipped). Anything else is dropped. */
const STRING_KEYS = [
  "name", "firstName", "lastName", "email", "phone", "businessName", "zipCode",
  "subject", "message", "loanAmount", "loanType", "propertyAddress", "creditScore",
  "annualRevenue", "monthlyRevenue", "yearsInBusiness", "equipmentDescription",
  "page_url", "ref",
  // attribution, same keys as Axiant's window.__axAttr()
  "lead_source", "lead_channel", "lead_referrer", "lead_landing_page", "lead_submitted_from",
  "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
  "gclid", "gbraid", "wbraid", "fbclid", "msclkid",
  // consent record, same keys as Axiant's __axConsentFields()
  "termsVersion", "consentText", "consentAt",
];

/** AXP-<SITE>-<base36 time>-<random>. Still matches the CRM's AXP- handling. */
const REF_RX = /^AXP-[A-Z]{2,5}-[A-Z0-9]{4,12}-[A-Z0-9]{3,8}$/;

const json = (obj, status) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

function clip(v, max) {
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t ? t.slice(0, max) : undefined;
}

export function makeReference(abbr, now = Date.now()) {
  const rand = Math.random().toString(36).slice(2, 7).toUpperCase().padEnd(5, "0");
  return `AXP-${abbr}-${now.toString(36).toUpperCase()}-${rand}`;
}

/**
 * Browser body -> CRM payload. Whitelisted keys only; the site tag and form type
 * are decided here, not trusted from the browser.
 */
export function buildCrmPayload(body, site, now = Date.now()) {
  const out = {};
  for (const k of STRING_KEYS) {
    const v = clip(body[k], k === "message" || k === "consentText" ? 4000 : 1000);
    if (v !== undefined) out[k] = v;
  }

  out.form_type = FORM_TYPES.has(body.form_type) ? body.form_type : site.formType || "loan_app";

  const ref = typeof body.referenceNumber === "string" ? body.referenceNumber.trim() : "";
  out.referenceNumber =
    REF_RX.test(ref) && ref.startsWith(`AXP-${site.abbr}-`) ? ref : makeReference(site.abbr, now);

  // The one free-text column the CRM keeps on the lead itself (lead_type) names
  // the site, so "which landing site sent this" is a column, not a JSON scan.
  out.lead_type = `landing_${site.abbr.toLowerCase()}`;

  // The rep's first note. The CRM clips message to 500 chars, so the site goes first.
  const tag = `Site: ${site.domain} (${site.abbr})`;
  out.message = out.message && out.message.startsWith(tag) ? out.message : [tag, out.message].filter(Boolean).join("\n");

  if (body.termsAccepted === true) out.termsAccepted = true;
  if (typeof body.smsConsent === "boolean") out.smsConsent = body.smsConsent;

  const c = body.consent;
  if (c && typeof c === "object" && c.accepted === true) {
    const wording = clip(c.wording, 4000);
    if (wording) {
      out.consent = { accepted: true, wording, surface: "inline" };
      const terms = clip(c.terms_url, 500);
      if (terms) out.consent.terms_url = terms;
      if (typeof c.sms === "boolean") {
        out.consent.sms = c.sms;
        const smsWording = clip(c.sms_wording, 4000);
        if (smsWording) out.consent.sms_wording = smsWording;
      }
    }
  }
  return out;
}

function originAllowed(request, site) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let host;
  try {
    host = new URL(origin).hostname;
  } catch {
    return false;
  }
  if (host === "localhost" || host === "127.0.0.1") return true;
  // Also this account's preview URLs, so a test lead can be sent before merging:
  // <branch>-<worker>.<acct>.workers.dev and <hash>.<project>.pages.dev.
  return site.hosts.some(
    (h) =>
      host === h ||
      (h.endsWith(".workers.dev") && host.endsWith(`-${h}`)) ||
      (h.endsWith(".pages.dev") && host.endsWith(`.${h}`)),
  );
}

/**
 * @param {Request} request
 * @param {{ CRM_INTAKE_SHARED_KEY?: string }} env
 * @param {{ abbr: string, domain: string, hosts: string[], formType?: string }} site
 * @param {typeof fetch} [fetchImpl] injectable for tests
 */
export async function handleLead(request, env, site, fetchImpl = fetch) {
  if (request.method !== "POST") return json({ ok: false, error: "Method not allowed" }, 405);
  if (!originAllowed(request, site)) return json({ ok: false, error: "Forbidden" }, 403);

  const key = env && typeof env.CRM_INTAKE_SHARED_KEY === "string" ? env.CRM_INTAKE_SHARED_KEY.trim() : "";
  if (!key) {
    console.error(`[lead] CRM_INTAKE_SHARED_KEY is not set on ${site.abbr}; Formspree still has the lead`);
    return json({ ok: false, error: "Intake not configured" }, 503);
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY_BYTES) return json({ ok: false, error: "Too large" }, 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ ok: false, error: "Invalid JSON" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "Invalid JSON" }, 400);

  // Formspree's honeypot field: a filled one is a bot. Answer as if it worked.
  if (typeof body._gotcha === "string" && body._gotcha.trim()) return json({ ok: true }, 200);

  const payload = buildCrmPayload(body, site);
  if (!payload.email && !payload.phone) return json({ ok: false, error: "email or phone is required" }, 400);

  // Visitor IP + UA go on the CRM's consent record (recordWebsiteConsent), same
  // headers Axiant's relay sends. Trusted there only because the key is present.
  const ip = request.headers.get("cf-connecting-ip") || "";
  const ua = request.headers.get("user-agent") || "";

  let res;
  try {
    res = await fetchImpl(CRM_ENDPOINT, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-intake-key": key,
        ...(ip ? { "x-ax-client-ip": ip } : {}),
        ...(ua ? { "x-ax-client-ua": ua.slice(0, 512) } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(CRM_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`[lead] CRM unreachable from ${site.abbr}:`, (err && err.name) || err);
    return json({ ok: false, error: "Upstream unavailable" }, 504);
  }

  // Upstream detail goes to the Worker log, never to the public response.
  const text = await res.text().catch(() => "");
  if (!res.ok) console.error(`[lead] CRM ${res.status} for ${payload.referenceNumber}: ${text.slice(0, 500)}`);
  return json({ ok: res.ok, ref: payload.referenceNumber }, res.status);
}
