// Unit tests for the /api/lead relay. Run: node --test worker/
// Every CRM call is a mocked fetch; nothing here touches the real CRM.
import { test } from "node:test";
import assert from "node:assert/strict";
import { handleLead, buildCrmPayload, CRM_ENDPOINT } from "./lead-handler.js";

const SITE = { abbr: "TST", domain: "test.example", hosts: ["test.example", "www.test.example"], formType: "loan_app" };
const KEY = "test-key-not-real";

function req(body, { method = "POST", origin = "https://test.example", headers = {} } = {}) {
  return new Request("https://test.example/api/lead", {
    method,
    headers: { "content-type": "application/json", ...(origin ? { origin } : {}), ...headers },
    body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
  });
}

function mockFetch(status = 201, text = '{"ok":true}') {
  const calls = [];
  const fn = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return new Response(text, { status });
  };
  fn.calls = calls;
  return fn;
}

const LEAD = {
  form_type: "loan_app",
  name: "Test Lead DO NOT CONTACT",
  email: "test@example.com",
  phone: "5555550100",
  message: "hello",
  referenceNumber: "AXP-TST-MJ1ABCDE-XY12Z",
  page_url: "https://test.example/page",
  lead_channel: "organic_search",
  lead_landing_page: "https://test.example/landing?utm_source=chatgpt.com",
  lead_submitted_from: "/page",
  utm_source: "chatgpt.com",
  termsAccepted: true,
  termsVersion: "2026-12-22",
  consentText: "I agree to the Privacy Policy and Terms",
  consentAt: "2026-12-22T10:00:00.000Z",
  consent: { accepted: true, wording: "I agree to the Privacy Policy and Terms", surface: "inline", terms_url: "https://axiantpartners.com/terms-and-conditions.html" },
  evil: "dropped",
};

test("non-POST is 405", async () => {
  const f = mockFetch();
  const r = await handleLead(req(null, { method: "GET" }), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f);
  assert.equal(r.status, 405);
  assert.equal(f.calls.length, 0);
});

test("missing secret is 503 and never calls the CRM", async () => {
  const f = mockFetch();
  const r = await handleLead(req(LEAD), {}, SITE, f);
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false, error: "Intake not configured" });
  assert.equal(f.calls.length, 0);
});

test("foreign or missing Origin is 403", async () => {
  const f = mockFetch();
  assert.equal((await handleLead(req(LEAD, { origin: "https://evil.example" }), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f)).status, 403);
  assert.equal((await handleLead(req(LEAD, { origin: null }), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f)).status, 403);
  assert.equal(f.calls.length, 0);
});

test("bad JSON is 400", async () => {
  const f = mockFetch();
  const r = await handleLead(req("{nope"), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f);
  assert.equal(r.status, 400);
});

test("no email and no phone is 400", async () => {
  const f = mockFetch();
  const r = await handleLead(req({ name: "x" }), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f);
  assert.equal(r.status, 400);
  assert.equal(f.calls.length, 0);
});

test("honeypot filled: 200, nothing forwarded", async () => {
  const f = mockFetch();
  const r = await handleLead(req({ ...LEAD, _gotcha: "bot" }), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f);
  assert.equal(r.status, 200);
  assert.equal(f.calls.length, 0);
});

test("forwards to the CRM with key, client ip/ua, whitelisted payload", async () => {
  const f = mockFetch(201);
  const r = await handleLead(
    req(LEAD, { headers: { "cf-connecting-ip": "203.0.113.7", "user-agent": "UA-test" } }),
    { CRM_INTAKE_SHARED_KEY: KEY },
    SITE,
    f,
  );
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { ok: true, ref: LEAD.referenceNumber });
  assert.equal(f.calls.length, 1);
  const { url, init, body } = f.calls[0];
  assert.equal(url, CRM_ENDPOINT);
  assert.equal(init.headers["x-intake-key"], KEY);
  assert.equal(init.headers["x-ax-client-ip"], "203.0.113.7");
  assert.equal(init.headers["x-ax-client-ua"], "UA-test");
  assert.equal(body.form_type, "loan_app");
  assert.equal(body.referenceNumber, LEAD.referenceNumber);
  assert.equal(body.lead_type, "landing_tst");
  assert.ok(body.message.startsWith("Site: test.example (TST)\nhello"));
  assert.equal(body.lead_landing_page, LEAD.lead_landing_page);
  assert.equal(body.utm_source, "chatgpt.com");
  assert.equal(body.termsAccepted, true);
  assert.equal(body.consent.accepted, true);
  assert.equal(body.consent.terms_url, LEAD.consent.terms_url);
  assert.equal(body.evil, undefined);
});

test("CRM error status passes through; detail is not leaked", async () => {
  const f = mockFetch(422, '{"error":"The Terms and Conditions must be accepted"}');
  const r = await handleLead(req(LEAD), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f);
  assert.equal(r.status, 422);
  assert.deepEqual(await r.json(), { ok: false, ref: LEAD.referenceNumber });
});

test("CRM unreachable is 504", async () => {
  const f = async () => { throw new TypeError("network"); };
  const r = await handleLead(req(LEAD), { CRM_INTAKE_SHARED_KEY: KEY }, SITE, f);
  assert.equal(r.status, 504);
});

test("preview hosts of this Worker / Pages project are allowed, look-alikes are not", async () => {
  const site = { ...SITE, hosts: ["test.example", "w.acct.workers.dev", "proj.pages.dev"] };
  const f = mockFetch();
  const env = { CRM_INTAKE_SHARED_KEY: KEY };
  for (const o of ["https://feature-x-w.acct.workers.dev", "https://abc123.proj.pages.dev"])
    assert.equal((await handleLead(req(LEAD, { origin: o }), env, site, f)).status, 201, o);
  for (const o of ["https://w.acct.workers.dev.evil.example", "https://evilw.acct.workers.dev", "https://xproj.pages.dev"])
    assert.equal((await handleLead(req(LEAD, { origin: o }), env, site, f)).status, 403, o);
});

test("bad or foreign reference numbers are replaced; form_type is constrained", () => {
  const p1 = buildCrmPayload({ email: "a@b.co", referenceNumber: "AXP-OTHER-1-2", form_type: "match_partial" }, SITE);
  assert.match(p1.referenceNumber, /^AXP-TST-[A-Z0-9]+-[A-Z0-9]{5}$/);
  assert.equal(p1.form_type, "loan_app");
  const p2 = buildCrmPayload({ email: "a@b.co", form_type: "contact" }, SITE);
  assert.equal(p2.form_type, "contact");
});

test("unticked consent is not forwarded as accepted", () => {
  const p = buildCrmPayload({ email: "a@b.co", termsAccepted: false, consent: { accepted: false, wording: "x" } }, SITE);
  assert.equal(p.termsAccepted, undefined);
  assert.equal(p.consent, undefined);
});

test("Worker entry routes /api/lead to the handler and everything else to assets", async () => {
  const worker = (await import("./index.js")).default;
  const env = { ASSETS: { fetch: async () => new Response("asset", { status: 200 }) } };
  const host = (await import("./index.js")).SITE.domain;
  const lead = await worker.fetch(new Request(`https://${host}/api/lead`, { method: "POST", headers: { origin: `https://${host}` }, body: "{}" }), env);
  assert.equal(lead.status, 503); // no secret in this env
  const page = await worker.fetch(new Request(`https://${host}/`), env);
  assert.equal(await page.text(), "asset");
});
