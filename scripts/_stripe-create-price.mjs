// TEMPORARY: create the missing Stripe TEST-mode Premium product + monthly price.
// Prints the new price id only (ids are not secrets). No live/test-payment made.
import fs from "node:fs";

const out = {};
for (const line of fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const key = out.STRIPE_SECRET_KEY;

if (!key.startsWith("sk_test_")) {
  console.error("Refusing: STRIPE_SECRET_KEY is not a test-mode key.");
  process.exit(1);
}

const auth = { Authorization: `Bearer ${key}`, "content-type": "application/x-www-form-urlencoded" };

async function post(path, params) {
  const body = new URLSearchParams();
  const add = (prefix, value) => {
    for (const [k, v] of Object.entries(value)) {
      if (v === undefined || v === null) continue;
      body.append(prefix ? `${prefix}[${k}]` : k, String(v));
    }
  };
  for (const [k, v] of Object.entries(params)) {
    if (v && typeof v === "object" && !Array.isArray(v)) add(k, v);
    else body.append(k, String(v));
  }
  const res = await fetch(`https://api.stripe.com/v1/${path}`, {
    method: "POST",
    headers: auth,
    body,
  });
  return res.json();
}

const product = await post("products", {
  name: "WedPlan Premium",
  metadata: { source: "wedplan-client setup (test mode)" },
});

if (product.error) {
  console.error("products.create error:", product.error.type, product.error.message);
  process.exit(1);
}

const price = await post("prices", {
  product: product.id,
  unit_amount: 1900,
  currency: "usd",
  recurring: { interval: "month" },
  nickname: "Premium monthly",
});

console.log("product id:", product.id);
if (price.error) {
  console.error("prices.create error:", price.error.type, price.error.message);
  process.exit(1);
}
console.log("price id:", price.id, "amount:", price.unit_amount, price.currency, price.recurring?.interval);
