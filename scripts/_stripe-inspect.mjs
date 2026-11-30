// TEMPORARY: read-only Stripe test-mode inspection of the configured price id.
// Prints NO secrets — only ids/amounts.
import fs from "node:fs";

const out = {};
for (const line of fs.readFileSync(new URL("../.env", import.meta.url), "utf8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
}

const key = out.STRIPE_SECRET_KEY;
const configured = out.STRIPE_PREMIUM_PRICE_ID;
console.log("configured STRIPE_PREMIUM_PRICE_ID prefix:", String(configured).slice(0, 5));

const auth = { Authorization: `Bearer ${key}` };

async function get(url) {
  const res = await fetch(url, { headers: auth });
  return res.json();
}

const prices = await get(
  `https://api.stripe.com/v1/prices?product=${encodeURIComponent(configured)}&active=true&limit=10`,
);
if (prices.error) {
  console.log("prices.list error:", prices.error.type, prices.error.message);
} else {
  console.log("active prices for that product:", prices.data.length);
  for (const p of prices.data) {
    console.log(" -", p.id, "unit_amount=", p.unit_amount, p.currency, "interval=", p.recurring?.interval);
  }
}

const product = await get(`https://api.stripe.com/v1/products/${encodeURIComponent(configured)}`);
if (product.error) {
  console.log("products.get error:", product.error.type, product.error.message);
} else {
  console.log("product:", product.id, "active=", product.active, "name=", product.name);
  const dp = product.default_price;
  if (typeof dp === "string") {
    const d = await get(`https://api.stripe.com/v1/prices/${encodeURIComponent(dp)}`);
    console.log("default_price:", d.id, d.unit_amount, d.currency, "active=", d.active, "interval=", d.recurring?.interval);
  } else if (dp && dp.id) {
    console.log("default_price:", dp.id, dp.unit_amount, dp.currency, "active=", dp.active, "interval=", dp.recurring?.interval);
  }
}

// List every price (any status) and every product in the test account.
for (const [label, url] of [
  ["prices(all)", "https://api.stripe.com/v1/prices?limit=100"],
  ["products(all)", "https://api.stripe.com/v1/products?limit=100"],
]) {
  const r = await get(url);
  if (r.error) {
    console.log(label, "error:", r.error.type, r.error.message);
    continue;
  }
  console.log(`${label}: ${r.data.length}`);
  for (const it of r.data) {
    if (it.object === "price") {
      console.log(
        "  price", it.id, "product=", typeof it.product === "string" ? it.product : it.product?.id,
        "unit=", it.unit_amount, it.currency, "interval=", it.recurring?.interval, "active=", it.active,
      );
    } else {
      console.log("  product", it.id, "active=", it.active, "name=", it.name, "default_price=", typeof it.default_price === "string" ? it.default_price : it.default_price?.id);
    }
  }
}
