/**
 * Site-wide behaviors: demo form guard, sticky financing CTA bar.
 * Sticky bar show/hide matches commercialfinancereferrals.com (axiant-referral-landing-baseline) logic.
 */
document.addEventListener('DOMContentLoaded', () => {
  document.querySelectorAll('form').forEach((form) => {
    form.addEventListener('submit', (event) => {
      if (
        form.classList.contains('referral-form') ||
        /formspree\.io/i.test(form.getAttribute('action') || '')
      ) {
        return;
      }
      event.preventDefault();
      alert(
        'Starter form only. Connect this to your CRM or application workflow in Cursor.'
      );
    });
  });

  initStickyFinancingCta();
});

function initStickyFinancingCta() {
  const AXIANT_MATCH =
    'https://axiantpartners.com/match?ref=commercialvehicleguide';

  const stickyHtml = `
    <div class="sticky-cta-bar" id="sticky-cta" aria-hidden="true">
      <div class="container sticky-cta-inner">
        <p class="sticky-cta-text">Need financing for your truck or equipment?</p>
        <a href="#" class="btn sticky-cta-btn" id="sticky-cta-btn">Apply Now</a>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', stickyHtml);

  const stickyBar = document.getElementById('sticky-cta');
  const btn = document.getElementById('sticky-cta-btn');
  const applyEl = document.getElementById('apply');
  const footer = document.querySelector('.site-footer');

  if (applyEl && btn) {
    btn.href = '#apply';
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      const reduced =
        window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      applyEl.scrollIntoView({
        behavior: reduced ? 'auto' : 'smooth',
        block: 'start',
      });
    });
  } else if (btn) {
    btn.href = AXIANT_MATCH;
    btn.target = '_blank';
    btn.rel = 'noopener noreferrer';
  }

  function toggleStickyBar() {
    const scrollY = window.scrollY || window.pageYOffset;
    const footerTop = footer ? footer.getBoundingClientRect().top : Infinity;
    const footerInView = footerTop < window.innerHeight;
    const pastHero = scrollY > 400;
    if (pastHero && !footerInView) {
      stickyBar.classList.add('visible');
      stickyBar.setAttribute('aria-hidden', 'false');
    } else {
      stickyBar.classList.remove('visible');
      stickyBar.setAttribute('aria-hidden', 'true');
    }
  }

  window.addEventListener(
    'scroll',
    () => {
      requestAnimationFrame(toggleStickyBar);
    },
    { passive: true }
  );
  if (footer) {
    const obs = new IntersectionObserver(
      () => {
        requestAnimationFrame(toggleStickyBar);
      },
      { threshold: 0, rootMargin: '0px' }
    );
    obs.observe(footer);
  }
  toggleStickyBar();
}

/* Lead-form consent: the ONE place this site's consent wording lives.
   Wording mirrors axiantpartners.com match.html (Terms/Privacy + calls consent, required;
   separate optional SMS box), adapted to this site's name. Inserted above the submit button of
   every lead form (.referral-form / Formspree forms). The terms box is required, so the browser
   blocks submit until it is checked; checked boxes post as agreeToTerms=yes / smsConsent=yes. */
const LEAD_CONSENT_TERMS = "I agree to the Commercial Vehicle Guide <a href=\"/privacy-policy.html\" target=\"_blank\">Privacy Policy</a> and <a href=\"/terms-and-conditions.html\" target=\"_blank\">Terms and Conditions</a>, and I consent to receive calls from Axiant Partners at the phone number I provided, including through automated technology, about my inquiry and financing options. Consent is not a condition of any purchase.";
const LEAD_CONSENT_SMS = "(Optional) I agree to receive SMS text messages from Axiant Partners at the phone number provided about my financing request, application status and next steps. Consent is not a condition of any purchase. Msg &amp; data rates may apply. Msg frequency varies. Reply STOP to opt out, HELP for help. See our <a href=\"/privacy-policy.html\" target=\"_blank\">Privacy Policy</a> and <a href=\"/terms-and-conditions.html\" target=\"_blank\">Terms</a>.";
const LEAD_CONSENT_PARTNER = "(Optional) I agree that Axiant Partners' lending partners and marketing partners, including lead buyers, may call and text me at the phone number I provided about financing and other products and services, including with autodialed calls, automated text messages, and prerecorded or artificial voice messages. Consent is not a condition of any purchase. Msg &amp; data rates may apply. Msg frequency varies. Reply STOP to a partner's text to opt out. See our <a href=\"/privacy-policy.html\" target=\"_blank\">Privacy Policy</a> and <a href=\"/terms-and-conditions.html\" target=\"_blank\">Terms</a>.";

function addLeadConsent() {
  document.querySelectorAll('form').forEach((form) => {
    const isLead =
      form.classList.contains('referral-form') ||
      /formspree\.io/i.test(form.getAttribute('action') || '');
    if (!isLead || form.querySelector('.lead-consent')) return;
    const btn = form.querySelector('button[type="submit"], input[type="submit"]');
    if (!btn) return;
    const box = document.createElement('div');
    box.className = 'lead-consent';
    box.innerHTML =
      '<label class="lead-consent__item"><input type="checkbox" name="agreeToTerms" value="yes" required><span>' + LEAD_CONSENT_TERMS + '</span></label>' +
      '<label class="lead-consent__item"><input type="checkbox" name="smsConsent" value="yes"><span>' + LEAD_CONSENT_SMS + '</span></label>' +
      '<label class="lead-consent__item"><input type="checkbox" name="partnerConsent" value="yes"><span>' + LEAD_CONSENT_PARTNER + '</span></label>';
    const anchor = btn.closest('.form-actions') || btn;
    anchor.parentNode.insertBefore(box, anchor);
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', addLeadConsent);
} else {
  addLeadConsent();
}
