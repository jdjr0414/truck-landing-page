// Worker entry for commercialvehicleguide.com.
//
// Runs ONLY for /api/* (assets.run_worker_first in wrangler.jsonc); every page
// and file is still served straight from static assets, exactly as before.
// /api/lead relays a form submission to the Axiant CRM: see ./lead-handler.js.
// Secret: CRM_INTAKE_SHARED_KEY (wrangler secret put CRM_INTAKE_SHARED_KEY).
// Until it is set, /api/lead answers 503 and Formspree keeps every lead.

import { handleLead } from "./lead-handler.js";

export const SITE = {
  abbr: "CVG",
  domain: "commercialvehicleguide.com",
  hosts: ["commercialvehicleguide.com", "www.commercialvehicleguide.com", "truck-landing-page.jdjr0414.workers.dev"],
  formType: "loan_app",
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/lead") return handleLead(request, env, SITE);
    return env.ASSETS.fetch(request);
  },
};
