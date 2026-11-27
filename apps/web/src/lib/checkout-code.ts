// src/lib/checkout-code.ts
//
// A discount code handed out as a link, app.pokercreator.ai/checkout?code=…,
// has to survive sign-up: the confirmation email can come back long after the
// ten-minute destination cookie (lib/next-cookie.ts) is gone. So src/proxy.ts
// keeps the code in its own cookie, sent only to /checkout, and the checkout
// page falls back to it when the URL has none. Which codes mean what lives in
// app/checkout/revenuecat.ts; this is only the part the proxy needs too.

/** RevenueCat's code alphabet; anything else is never a code. */
export const CODE_SHAPE = /^[A-Za-z0-9_]{1,40}$/;

export const CODE_COOKIE = 'pc_checkout_code';

/** Long enough to sign up and come back; a campaign code, not a preference. */
export const CODE_COOKIE_MAX_AGE = 30 * 86_400;
