// TEMPORARY: create one Stripe TEST checkout session and show which
// subscription-related fields Checkout.Session actually carries.
import fs from "node:fs";

const out = {};
for (const line of fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

if (!out.STRIPE_SECRET_KEY.startsWith("sk_test_")) {
  console.error("Refusing: not a test key.");
  process.exit(1);
}

const Stripe = (await import("stripe")).default;
const stripe = new Stripe(out.STRIPE_SECRET_KEY);

const session = await stripe.checkout.sessions.create({
  mode: "subscription",
  line_items: [{ price: out.STRIPE_PREMIUM_PRICE_ID, quantity: 1 }],
  client_reference_id: "probe_inspect",
  metadata: { vendorId: "probe_inspect", plan: "premium" },
  success_url: "http://localhost:3000/vendor/subscription?status=success",
  cancel_url: "http://localhost:3000/vendor/subscription?status=cancelled",
});

console.log("session id:", session.id);
console.log("session.status:", session.status);
console.log("has subscription key:", "subscription" in session, "=", session.subscription);
console.log("has subscription_details key:", "subscription_details" in session);
console.log("mode:", session.mode, "payment_status:", session.payment_status);

const keys = Object.keys(session).filter((k) => k.toLowerCase().includes("subscr"));
console.log("subscription-ish keys on session:", keys.join(", "));
for (const k of keys) console.log("  ", k, "=", JSON.stringify(session[k]));

await stripe.checkout.sessions.expire(session.id);
console.log("expired the probe session (no payment, no subscription kept).");
