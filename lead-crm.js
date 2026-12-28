/* lead-crm.js: send every lead form on this site to the Axiant CRM as well.
 *
 * WHAT IT DOES
 *   On submit of any lead form (a form with an email or phone field), POSTs the
 *   lead to /api/lead (this site's Worker), which relays it to the same CRM intake
 *   axiantpartners.com uses. The form's own Formspree submission is NOT touched:
 *   it still runs, still shows the same success message or thank-you page, and
 *   stays the backup copy of every lead. This call is fire-and-forget
 *   (keepalive, survives a page redirect) and never blocks or fails the form.
 *
 * ATTRIBUTION
 *   Ported from axiantpartners.com/attribution.js (first touch, kept in
 *   sessionStorage; 90-day ad click ids in localStorage). Loaded on every page so
 *   the landing page is the page the visitor really arrived on.
 *
 * CONSENT
 *   This file does not own the consent wording; it READS whatever box the form
 *   shows and sends that label, exactly as shown, like Axiant's __axConsentFields():
 *     terms box: name="agreeToTerms" | [data-lead-consent-terms] | [data-lead-consent] | name="consent"
 *     SMS box:   name="smsConsent" (optional; sent as smsConsent + consent.sms)
 *   Only if a lead form has NO terms box does it add a fallback one from CONSENT
 *   below (after the site's own scripts have run), and it removes that fallback
 *   the moment the site's own box appears. Submitting without the terms box
 *   ticked is blocked for both paths (Formspree and CRM).
 *
 * Opt a form out with data-lead-ignore. Keep this file the same across the six
 * landing sites except the SITE and CONSENT blocks.
 */
(function () {
  'use strict';

  /* ── per-site ───────────────────────────────────────────────────────────── */
  var SITE = {
    abbr: 'CVG',
    domain: 'commercialvehicleguide.com',
    formType: 'loan_app', // loan_app = application email to the team
    loanType: 'Commercial vehicle financing',
    subject: ''
  };

  /* ── FALLBACK consent wording, used only when the form has no box (see header) ── */
  var CONSENT = {
    version: '2026-12-22',
    termsUrl: 'https://axiantpartners.com/terms-and-conditions.html',
    privacyUrl: 'https://axiantpartners.com/privacy-policy.html',
    // {privacy} and {terms} become links. Same wording as axiantpartners.com/match.html.
    text: 'I agree to the {privacy} and {terms}, and I consent to receive calls from Axiant Partners at the phone number I provided, including through automated technology, about my inquiry and financing options. Consent is not a condition of any purchase.',
    inject: true
  };

  var ENDPOINT = '/api/lead';

  /* ── attribution (port of axiantpartners.com/attribution.js) ────────────── */
  var KEY = 'ax_attr';
  var CLICK_KEY = 'ax_click_ids';
  var CLICK_IDS = ['gclid', 'gbraid', 'wbraid', 'msclkid'];
  var PARAM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'gbraid', 'wbraid', 'fbclid', 'msclkid'];

  function readParams() {
    try { return new URLSearchParams(location.search); } catch (e) { return null; }
  }
  function ownHost(h) {
    var me = location.hostname.replace(/^www\./, '').toLowerCase();
    return h === me || h === SITE.domain;
  }
  function classify(ref, p) {
    if (p && (p.get('gclid') || p.get('gbraid') || p.get('wbraid') || p.get('utm_medium') === 'cpc' || p.get('utm_medium') === 'ppc')) return 'paid';
    var src = '';
    try { src = ((p && p.get('utm_source')) || '').toLowerCase(); } catch (e) { src = ''; }
    if (src && /(chatgpt|openai|copilot|perplexity|claude\.ai|anthropic|gemini|bard|you\.com|poe\.com|phind)/.test(src)) return 'ai_assistant';
    var h = '';
    try { h = ref ? new URL(ref).hostname.replace(/^www\./, '').toLowerCase() : ''; } catch (e) { h = ''; }
    if (!h) return 'direct';
    if (ownHost(h)) return 'internal';
    if (/(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com|perplexity\.ai|claude\.ai|anthropic\.com|gemini\.google\.com|bard\.google\.com|copilot\.microsoft\.com|you\.com|poe\.com|phind\.com|arc\.net)$/.test(h)) return 'ai_assistant';
    if (/(^|\.)(google\.[a-z.]+|bing\.com|duckduckgo\.com|search\.yahoo\.com|yahoo\.com|ecosia\.org|brave\.com|startpage\.com|baidu\.com|yandex\.[a-z]+)$/.test(h)) return 'organic_search';
    if (/(^|\.)(facebook\.com|instagram\.com|linkedin\.com|lnkd\.in|t\.co|twitter\.com|x\.com|reddit\.com|youtube\.com|tiktok\.com|pinterest\.com)$/.test(h)) return 'social';
    return 'referral';
  }
  function capture() {
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) {}
    if (saved && saved.channel) return saved;
    var p = readParams(), ref = document.referrer || '';
    var a = {
      channel: classify(ref, p),
      referrer: ref || '(none)',
      // Absolute, so the CRM card and the team email show WHICH site.
      landing_page: location.origin + location.pathname + (location.search || ''),
      captured_at: new Date().toISOString()
    };
    if (p) PARAM_KEYS.forEach(function (k) { var v = p.get(k); if (v) a[k] = v; });
    try { sessionStorage.setItem(KEY, JSON.stringify(a)); } catch (e) {}
    return a;
  }
  var attr = capture();
  (function () {
    var p = readParams(); if (!p) return;
    var ids = {}, any = false;
    CLICK_IDS.forEach(function (k) { var v = p.get(k); if (v) { ids[k] = v; any = true; } });
    if (!any) return;
    ids.at = Date.now();
    try { localStorage.setItem(CLICK_KEY, JSON.stringify(ids)); } catch (e) {}
  })();
  function storedClickIds() {
    try {
      var c = JSON.parse(localStorage.getItem(CLICK_KEY) || 'null');
      if (c && c.at && Date.now() - c.at < 90 * 864e5) return c;
    } catch (e) {}
    return null;
  }
  /** Same shape as Axiant's window.__axAttr(). */
  function attribution() {
    var a = attr || {}, bits = [];
    bits.push('Site: ' + SITE.domain);
    bits.push('Channel: ' + (a.channel || 'unknown'));
    bits.push('Landed on: ' + (a.landing_page || '?'));
    bits.push('Referrer: ' + (a.referrer || '(none)'));
    if (a.utm_source) bits.push('Campaign: ' + a.utm_source + ' / ' + (a.utm_medium || '?') + (a.utm_campaign ? ' / ' + a.utm_campaign : ''));
    var out = {
      lead_source: bits.join(' | '),
      lead_channel: a.channel || 'unknown',
      lead_referrer: a.referrer || '(none)',
      lead_landing_page: a.landing_page || '',
      lead_submitted_from: location.pathname
    };
    PARAM_KEYS.forEach(function (k) { if (a[k]) out[k] = a[k]; });
    var c = storedClickIds();
    if (c) CLICK_IDS.forEach(function (k) { if (!out[k] && c[k]) out[k] = c[k]; });
    return out;
  }
  window.__lpAttr = attribution;

  /* ── forms ──────────────────────────────────────────────────────────────── */
  function isLeadForm(form) {
    if (!form || form.nodeName !== 'FORM' || form.hasAttribute('data-lead-ignore')) return false;
    // Only forms that really deliver somewhere: Formspree, a JS-handled form with
    // no action, or one marked data-lead-form. Never a "starter" form a site guard blocks.
    var action = (form.getAttribute('action') || '').toLowerCase();
    if (action && action.indexOf('formspree.io') === -1 && !form.hasAttribute('data-lead-form')) return false;
    return !!form.querySelector('input[type="email"],input[type="tel"],[name="email"],[name="phone"]');
  }
  var SITE_BOX = 'input[type="checkbox"][name="agreeToTerms"],input[type="checkbox"][data-lead-consent-terms],' +
    'input[type="checkbox"][data-lead-consent]:not([data-lead-consent-fallback]),input[type="checkbox"][name="consent"]';
  /** The site's own terms box if it has one, else our fallback, else null. */
  function consentBox(form) {
    return form.querySelector(SITE_BOX) || form.querySelector('input[type="checkbox"][data-lead-consent-fallback]');
  }
  function smsBox(form) {
    return form.querySelector('input[type="checkbox"][name="smsConsent"]');
  }
  function labelText(el) {
    var l = el && el.closest('label');
    if (!l && el && el.id) l = document.querySelector('label[for="' + el.id + '"]');
    return l ? l.textContent.replace(/\s+/g, ' ').trim().slice(0, 1000) : '';
  }
  function link(href, text) {
    var a = document.createElement('a');
    a.href = href; a.textContent = text; a.target = '_blank'; a.rel = 'noopener';
    a.style.color = 'inherit'; a.style.textDecoration = 'underline';
    return a;
  }
  var injectedCount = 0;
  function injectConsent(form) {
    var label = document.createElement('label');
    label.className = 'lead-consent-fallback';
    label.setAttribute('data-lead-consent-fallback', '');
    label.style.cssText = 'display:flex;gap:8px;align-items:flex-start;font-size:0.78rem;line-height:1.45;text-align:left;font-weight:400;cursor:pointer;';
    var box = document.createElement('input');
    box.type = 'checkbox';
    box.required = true;
    box.setAttribute('data-lead-consent-fallback', '');
    box.id = 'lead-consent-' + (++injectedCount);
    box.style.cssText = 'margin-top:3px;flex:0 0 auto;width:auto;';
    var span = document.createElement('span');
    CONSENT.text.split(/(\{privacy\}|\{terms\})/).forEach(function (part) {
      if (part === '{privacy}') span.appendChild(link(CONSENT.privacyUrl, 'Privacy Policy'));
      else if (part === '{terms}') span.appendChild(link(CONSENT.termsUrl, 'Terms and Conditions'));
      else if (part) span.appendChild(document.createTextNode(part));
    });
    label.appendChild(box);
    label.appendChild(span);
    // Match the form's own text colour (white on a dark card, dark on a light one):
    // the colour its inputs are typed in is the one the designer chose for that background.
    try {
      var ref = form.querySelector('input[type="text"],input[type="email"],input[type="tel"],textarea');
      if (ref) label.style.color = getComputedStyle(ref).color;
    } catch (_) {}
    var btn = form.querySelector('button[type="submit"],input[type="submit"],button:not([type])');
    if (btn && btn.parentNode) btn.parentNode.insertBefore(label, btn);
    else form.appendChild(label);
  }
  function setup() {
    var forms = document.querySelectorAll('form');
    for (var i = 0; i < forms.length; i++) {
      var f = forms[i];
      if (!isLeadForm(f)) continue;
      var own = f.querySelector(SITE_BOX);
      var fallback = f.querySelector('label[data-lead-consent-fallback]');
      if (own && fallback) fallback.parentNode.removeChild(fallback); // the site's box won
      else if (!own && !fallback && CONSENT.inject) injectConsent(f);
    }
  }

  function val(fd, names) {
    for (var i = 0; i < names.length; i++) {
      var v = fd.get(names[i]);
      if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return '';
  }
  var MAPPED = ['name', 'fullName', 'full_name', 'firstName', 'first_name', 'fname', 'lastName', 'last_name', 'lname',
    'email', 'phone', 'businessName', 'business_name', 'business', 'company', 'loanAmount', 'loan_amount', 'amount',
    'monthlyRevenue', 'monthly_revenue', 'creditScore', 'credit_score', 'equipmentDescription', 'equipmentNeeded',
    'equipment', 'message', 'helpNeed', 'consent', 'agreeToTerms', 'smsConsent', 'zipCode', 'zip'];
  function fieldLabel(form, name) {
    var el = form.querySelector('[name="' + name + '"]');
    var l = el && (el.closest('label') || (el.id && document.querySelector('label[for="' + el.id + '"]')));
    var t = '';
    if (l) {
      // A label that wraps its <select> would otherwise read out every option.
      var copy = l.cloneNode(true);
      var junk = copy.querySelectorAll('select,input,textarea,abbr');
      for (var i = 0; i < junk.length; i++) junk[i].parentNode.removeChild(junk[i]);
      t = copy.textContent.replace(/\s+/g, ' ').replace(/\*/g, '').trim();
    }
    return t || (el && el.getAttribute('placeholder') || '').replace(/\*/g, '').trim() || name;
  }
  function makeReference() {
    var ts = Date.now().toString(36).toUpperCase();
    var r = Math.random().toString(36).substring(2, 7).toUpperCase();
    while (r.length < 5) r += '0';
    return 'AXP-' + SITE.abbr + '-' + ts + '-' + r;
  }

  function consentFields(form) {
    var cb = consentBox(form);
    var f = { termsAccepted: !!(cb && cb.checked), termsVersion: CONSENT.version, consentText: '', consentAt: new Date().toISOString() };
    if (!f.termsAccepted) return f;
    f.consentText = labelText(cb);
    var t = cb.closest('label') && cb.closest('label').querySelector('a[href*="terms"]');
    f.consent = { accepted: true, wording: f.consentText, surface: 'inline', sticky_wording: null, terms_url: t ? t.href : null };
    var sms = smsBox(form);
    if (sms) {
      f.smsConsent = !!sms.checked;
      f.consent.sms = !!sms.checked;
      f.consent.sms_wording = labelText(sms);
    }
    return f;
  }

  function buildPayload(form) {
    var fd = new FormData(form);
    var first = val(fd, ['firstName', 'first_name', 'fname']), last = val(fd, ['lastName', 'last_name', 'lname']);
    var name = val(fd, ['name', 'fullName', 'full_name']) || [first, last].filter(Boolean).join(' ');
    var extras = [];
    var source = val(fd, ['_source']);
    if (source) extras.push('Form: ' + source);
    fd.forEach(function (v, k) {
      if (typeof v !== 'string' || !v.trim() || k.charAt(0) === '_' || MAPPED.indexOf(k) > -1) return;
      extras.push(fieldLabel(form, k) + ': ' + v.trim());
    });
    var userMessage = val(fd, ['message', 'helpNeed']);
    var a = attribution();
    var message = [userMessage, extras.join('\n'), '--- Source ---\n' + a.lead_source].filter(Boolean).join('\n\n');
    var p = {
      form_type: SITE.formType,
      name: name,
      firstName: first || undefined,
      lastName: last || undefined,
      email: val(fd, ['email']),
      phone: val(fd, ['phone']),
      businessName: val(fd, ['businessName', 'business_name', 'business', 'company']) || undefined,
      loanAmount: val(fd, ['loanAmount', 'loan_amount', 'amount']) || undefined,
      loanType: SITE.loanType || undefined,
      subject: SITE.subject || undefined,
      monthlyRevenue: val(fd, ['monthlyRevenue', 'monthly_revenue']) || undefined,
      creditScore: val(fd, ['creditScore', 'credit_score']) || undefined,
      zipCode: val(fd, ['zipCode', 'zip']) || undefined,
      equipmentDescription: val(fd, ['equipmentDescription', 'equipmentNeeded', 'equipment']) || undefined,
      message: message,
      referenceNumber: makeReference(),
      page_url: location.href,
      _gotcha: val(fd, ['_gotcha']) || undefined
    };
    var c = consentFields(form);
    for (var k in c) p[k] = c[k];
    for (var j in a) p[j] = a[j];
    return p;
  }

  function onSubmit(e) {
    var form = e.target;
    if (!isLeadForm(form)) return;
    var cb = consentBox(form);
    if (cb && !cb.checked) {
      // novalidate forms skip the browser's own check; stop BOTH paths here.
      e.preventDefault();
      e.stopImmediatePropagation();
      try { cb.setCustomValidity('Please tick this box to continue.'); cb.reportValidity(); } catch (_) {}
      var clear = function () { try { cb.setCustomValidity(''); } catch (_) {} cb.removeEventListener('change', clear); };
      cb.addEventListener('change', clear);
      return;
    }
    var now = Date.now();
    if (form.__leadSentAt && now - form.__leadSentAt < 4000) return; // double click
    form.__leadSentAt = now;
    var payload;
    try { payload = buildPayload(form); } catch (err) { return; }
    if (!payload.email && !payload.phone) return;
    try {
      fetch(ENDPOINT, {
        method: 'POST',
        keepalive: true,
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (r) {
        try { document.dispatchEvent(new CustomEvent('lead:crm', { detail: { ok: r.ok, status: r.status, ref: payload.referenceNumber } })); } catch (_) {}
      }).catch(function () {});
    } catch (_) {}
  }

  // Capture phase on document: runs before the form's own handler (and React's),
  // so the consent check can stop both and the CRM copy goes out first.
  document.addEventListener('submit', onSubmit, true);

  // After DOMContentLoaded AND a tick, so a site script that adds its own consent
  // box on DOMContentLoaded always goes first and no fallback is needed.
  function later() { setTimeout(setup, 0); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', later);
  else later();
  // Forms rendered or re-rendered later (popups, React) get their box too.
  if (window.MutationObserver) {
    var pending = false;
    new MutationObserver(function () {
      if (pending) return;
      pending = true;
      setTimeout(function () { pending = false; setup(); }, 50);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
