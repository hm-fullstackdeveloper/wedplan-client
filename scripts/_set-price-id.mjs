// TEMPORARY: replace ONLY the STRIPE_PREMIUM_PRICE_ID value in .env.
// Everything else in the file is preserved byte-for-byte. Prints nothing secret.
import fs from "node:fs";

const file = new URL("../.env", import.meta.url);
const priceId = process.argv[2];

if (!priceId || !priceId.startsWith("price_")) {
  console.error("Usage: node scripts/_set-price-id.mjs price_...");
  process.exit(1);
}

const before = fs.readFileSync(file, "utf8");
const lines = before.split(/\r?\n/);
const eol = before.includes("\r\n") ? "\r\n" : "\n";
let hits = 0;

const updated = lines.map((line) => {
  const m = line.match(/^(\s*STRIPE_PREMIUM_PRICE_ID\s*=\s*)(.*)$/);
  if (!m) return line;
  hits += 1;
  return `${m[1]}${priceId}`;
});

if (hits !== 1) {
  console.error(`Expected exactly 1 STRIPE_PREMIUM_PRICE_ID line, found ${hits}.`);
  process.exit(1);
}

fs.writeFileSync(file, updated.join(eol));
console.log("updated STRIPE_PREMIUM_PRICE_ID (1 line changed).");
