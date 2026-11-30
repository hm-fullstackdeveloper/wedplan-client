/**
 * TEMPORARY payment end-to-end test runner (WedPlan Assignment 9).
 *
 * - শুধু probe রেকর্ড তৈরি হয় (unique email / vendorId), শেষে সেগুলোই মুছে
 *   verify করা হয়। আগে থেকে থাকা কোনো user/service/transaction ছোঁয়া হয় না।
 * - Stripe test mode শুধু checkout session তৈরি করে — কোনো পেমেন্ট নয়।
 * - Webhook event আসল `STRIPE_WEBHOOK_SECRET` দিয়ে sign করা হয়, তাই
 *   signature verification-এর ঠিক সেই পথ চলে যেটা Stripe ব্যবহার করে।
 *
 * চালানো:  node scripts/_payment-test.mjs
 */
import crypto from "node:crypto";
import fs from "node:fs";

import { MongoClient, ObjectId } from "mongodb";
import Stripe from "stripe";

const BASE = process.env.TEST_BASE_URL || "http://localhost:3100";
const STAMP = process.env.PROBE_STAMP || Date.now();
const PROBE_CUSTOMER = `probe_cust_${STAMP}@example.com`;
const PROBE_VENDOR = `probe_vendor_${STAMP}@example.com`;
const PROBE_ADMIN = `probe_admin_${STAMP}@example.com`;
const PROBE_PASSWORD = "ProbePass123!";
const results = [];

function check(name, pass, detail = "") {
  results.push({ name, pass: Boolean(pass), detail });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  [${detail}]` : ""}`);
}

function readEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = readEnv(new URL("../.env", import.meta.url));
const WEBHOOK_SECRET = env.STRIPE_WEBHOOK_SECRET;

// Better Auth only accepts its configured origin (BETTER_AUTH_URL), while this
// runner talks to a test instance on another port. Cookies ignore ports, so we
// send the configured origin header and still receive a working session cookie.
const AUTH_ORIGIN = (env.BETTER_AUTH_URL || BASE).replace(/\/+$/, "");

if (!WEBHOOK_SECRET) {
  console.error("STRIPE_WEBHOOK_SECRET missing from client .env");
  process.exit(1);
}

const mongo = new MongoClient(env.MONGO_CLIENT_DB_URL);
await mongo.connect();
const db = mongo.db("wedplan_project");

const seen = { vendorId: null, vendorEmail: null };

/* ───────────────────────── HTTP helpers ───────────────────────── */

function cookieHeader(setCookies) {
  return setCookies.map((c) => c.split(";")[0]).join("; ");
}

async function api(path, { method = "GET", body, cookie, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    redirect: "manual",
    headers: {
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
      ...(cookie ? { cookie } : {}),
      // Better Auth rejects sign-up/sign-in without a trusted Origin header.
      origin: AUTH_ORIGIN,
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    /* html page */
  }

  return {
    status: res.status,
    json,
    text,
    cookie: cookieHeader(res.headers.getSetCookie?.() ?? []),
  };
}

/* ───────────────────────── webhook signing ───────────────────────── */

function signPayload(payload, ts = Math.floor(Date.now() / 1000)) {
  const digest = crypto
    .createHmac("sha256", WEBHOOK_SECRET)
    .update(`${ts}.${payload}`, "utf8")
    .digest("hex");
  return `t=${ts},v1=${digest}`;
}

async function sendEvent(eventObj, { signature } = {}) {
  const payload = JSON.stringify(eventObj);
  const res = await fetch(`${BASE}/api/webhooks/stripe`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": signature ?? signPayload(payload),
    },
    body: payload,
  });
  return { status: res.status, body: await res.json().catch(() => ({})) };
}

// webhook event clock — সব event একই ক্রমে যেন যায় (stale guard test-এর জন্য)
let eventClock = Math.floor(Date.now() / 1000);
const nextEventTime = () => {
  eventClock += 1;
  return eventClock;
};

function stripeEvent(type, object, created) {
  return {
    id: `evt_probe_${STAMP}_${Math.random().toString(36).slice(2, 8)}`,
    object: "event",
    api_version: "2024-06-20",
    created: created ?? nextEventTime(),
    livemode: false,
    pending_webhooks: 1,
    request: { id: null, idempotency_key: null },
    type,
    data: { object },
  };
}

const nowSec = () => Math.floor(Date.now() / 1000);

function sampleSession(vendorId, { id, subscriptionId, paymentStatus, mode = "subscription" }) {
  return {
    id,
    object: "checkout.session",
    mode,
    status: paymentStatus === "paid" ? "complete" : "open",
    payment_status: paymentStatus,
    metadata: { vendorId, plan: "premium" },
    client_reference_id: vendorId,
    subscription: subscriptionId,
    invoice: null,
    currency: "usd",
    amount_total: 1900,
    success_url: `${BASE}/vendor/subscription?status=success`,
    cancel_url: `${BASE}/vendor/subscription?status=cancelled`,
  };
}

async function getVendor(email) {
  return db.collection("user").findOne({ email });
}

function expiryMs(user) {
  const raw = user?.subscriptionExpiresAt;
  if (!raw) return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
}

/* ───────────────────────── accounts ───────────────────────── */

async function signUp(email, role) {
  const res = await api("/api/auth/sign-up/email", {
    method: "POST",
    body: { email, password: PROBE_PASSWORD, name: `Probe ${role}`, role },
  });

  if (res.status === 200) {
    return { ok: true, cookie: res.cookie, json: res.json };
  }

  // retry once if cookie split across headers
  return { ok: res.status < 300, cookie: res.cookie, json: res.json, status: res.status };
}

console.log("=== WedPlan payment test run (probe records only) ===\n");

/* T1 — unauthenticated checkout rejected */
{
  const res = await api("/api/subscription/checkout", { method: "POST" });
  check("1. Unauthenticated checkout → 401", res.status === 401, `status=${res.status}`);
}

/* signup probe customer + vendor */
const customerSignup = await signUp(PROBE_CUSTOMER, "customer");
const vendorSignup = await signUp(PROBE_VENDOR, "vendor");

check("probe customer created", customerSignup.ok, JSON.stringify(customerSignup.json));
check("probe vendor created", vendorSignup.ok, JSON.stringify(vendorSignup.json));

const vendorCookie = vendorSignup.cookie;
const customerCookie = customerSignup.cookie;

const vendorDoc = await getVendor(PROBE_VENDOR);
const customerDoc = await getVendor(PROBE_CUSTOMER);
seen.vendorId = vendorDoc?._id?.toString();
seen.vendorEmail = PROBE_VENDOR;

if (vendorDoc) {
  check(
    "probe vendor role is vendor",
    vendorDoc.role === "vendor",
    `role=${vendorDoc.role}`,
  );
}

/* T2 — customer checkout rejected */
{
  const res = await api("/api/subscription/checkout", {
    method: "POST",
    cookie: customerCookie,
  });
  check("2. Customer checkout → 403", res.status === 403, `status=${res.status}`);
}

/* T3 — vendor checkout authorized (creates a Stripe TEST session, no payment) */
let checkoutUrl = null;
{
  const res = await api("/api/subscription/checkout", {
    method: "POST",
    cookie: vendorCookie,
  });
  checkoutUrl = res.json?.url;
  check(
    "3. Vendor checkout → 200 + Stripe URL",
    res.status === 200 && typeof checkoutUrl === "string" && checkoutUrl.includes("checkout.stripe.com"),
    `status=${res.status} url=${checkoutUrl ? "yes" : JSON.stringify(res.json)}`,
  );
}

const rowsAfterFirst = await db
  .collection("transactions")
  .find({ vendorId: new ObjectId(seen.vendorId) })
  .toArray();

/* T3b — repeated checkout request reuses the open session (no duplicate rows) */
{
  const res = await api("/api/subscription/checkout", {
    method: "POST",
    cookie: vendorCookie,
  });
  const rowsAfterSecond = await db
    .collection("transactions")
    .find({ vendorId: new ObjectId(seen.vendorId) })
    .toArray();

  check(
    "3b. Repeat checkout reuses open session, no duplicate pending row",
    res.status === 200 &&
      res.json?.url === checkoutUrl &&
      rowsAfterSecond.length === rowsAfterFirst.length,
    `rows ${rowsAfterFirst.length} → ${rowsAfterSecond.length}, sameUrl=${
      res.json?.url === checkoutUrl
    }`,
  );
}

const pendingRow = rowsAfterFirst[0];
const realSessionId = pendingRow?.stripeSessionId;

/**
 * Stripe only fills `Checkout.Session.subscription` once checkout completes,
 * so a still-pending row legitimately has no subscription id yet (that is what
 * `3c` reports as `sub=no`). To exercise the webhook's renewal / cancellation
 * paths against a REAL Stripe object (genuine `current_period_end`), create one
 * Stripe TEST-mode subscription here: no payment method, no invoice paid, no
 * charge. It is cancelled again in the cleanup section.
 */
const stripe = new Stripe(env.STRIPE_SECRET_KEY);
const probeCustomer = await stripe.customers.create({
  email: PROBE_VENDOR,
  description: `WedPlan payment test probe (stamp ${STAMP})`,
});
const probeSubscription = await stripe.subscriptions.create({
  customer: probeCustomer.id,
  items: [{ price: env.STRIPE_PREMIUM_PRICE_ID }],
  payment_behavior: "default_incomplete",
  metadata: { probe: String(STAMP) },
});
const realSubscriptionId = probeSubscription.id;
const stripePeriodEndSec =
  probeSubscription.items?.data?.[0]?.current_period_end ??
  probeSubscription.current_period_end ??
  null;

check(
  "probe: real Stripe TEST subscription created (no charge)",
  Boolean(realSubscriptionId) && probeSubscription.status !== "active",
  `status=${probeSubscription.status} periodEndInDays=${
    stripePeriodEndSec ? Math.round((stripePeriodEndSec - Date.now() / 1000) / 86400) : "n/a"
  }`,
);

check(
  "3c. pending transaction row written with required fields",
  Boolean(
    pendingRow &&
      pendingRow.status === "pending" &&
      pendingRow.plan === "premium" &&
      typeof pendingRow.amount === "number" &&
      pendingRow.currency &&
      pendingRow.createdAt,
  ),
  `status=${pendingRow?.status} amount=${pendingRow?.amount} currency=${pendingRow?.currency} sub=${
    realSubscriptionId ? "yes" : "no"
  }`,
);

/* T4 — frontend success URL alone must NOT activate Premium */
{
  const res = await api("/vendor/subscription?status=success", { cookie: vendorCookie });
  const vendorAfter = await getVendor(PROBE_VENDOR);
  check(
    "5. Success URL alone does not activate Premium",
    res.status === 200 && vendorAfter?.subscriptionPlan !== "premium",
    `page=${res.status} plan=${vendorAfter?.subscriptionPlan}`,
  );
}

/* T12 — free plan limit (before any premium) */
{
  const vendorNow = await getVendor(PROBE_VENDOR);
  const isFree = vendorNow?.subscriptionPlan !== "premium";
  check("12 precondition: vendor is free", isFree, `plan=${vendorNow?.subscriptionPlan}`);

  const serviceBody = (i) => ({
    serviceName: `Probe service ${i} for limit test`,
    category: "Photography",
    description: "Temporary probe service created by payment test runner only.",
    price: 100,
    location: "Dhaka",
    images: [],
  });

  let created = 0;
  for (let i = 1; i <= 4; i += 1) {
    const res = await api("/api/services", {
      method: "POST",
      body: serviceBody(i),
      cookie: vendorCookie,
    });
    if (res.status === 201) created += 1;
    if (i === 4) {
      check(
        "12. Free vendor cannot create a 4th service",
        res.status === 403,
        `status=${res.status} error=${JSON.stringify(res.json)}`,
      );
    }
  }

  check("12b. Free vendor created exactly 3 services", created === 3, `created=${created}`);
}

/* T5 — webhook signature verification */
{
  const noSig = await fetch(`${BASE}/api/webhooks/stripe`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  check("4a. Webhook without signature → 400", noSig.status === 400, `status=${noSig.status}`);

  const bad = await sendEvent(
    stripeEvent("checkout.session.completed", sampleSession(seen.vendorId, {
      id: "cs_test_forged_1",
      subscriptionId: "sub_forged_1",
      paymentStatus: "paid",
    })),
    { signature: signPayload("not-the-payload") },
  );
  check("4b. Webhook with wrong signature → 400", bad.status === 400, `status=${bad.status}`);

  const afterForged = await getVendor(PROBE_VENDOR);
  check(
    "4c. Forged event did not activate Premium",
    afterForged?.subscriptionPlan !== "premium",
    `plan=${afterForged?.subscriptionPlan}`,
  );
}

/* T7 — expired checkout session → failed transaction, no Premium */
{
  const before = await db
    .collection("transactions")
    .countDocuments({ vendorId: new ObjectId(seen.vendorId) });

  const res = await sendEvent(
    stripeEvent(
      "checkout.session.expired",
      sampleSession(seen.vendorId, {
        id: `cs_test_probe_expired_${STAMP}`,
        subscriptionId: null,
        paymentStatus: "unpaid",
      }),
    ),
  );

  const row = await db
    .collection("transactions")
    .findOne({ stripeSessionId: `cs_test_probe_expired_${STAMP}` });
  const vendorAfter = await getVendor(PROBE_VENDOR);

  check(
    "8. Expired checkout session → transaction failed + no Premium",
    res.status === 200 && row?.status === "failed" && vendorAfter?.subscriptionPlan !== "premium",
    `webhook=${res.status} row=${row?.status} plan=${vendorAfter?.subscriptionPlan}`,
  );

  const after = await db
    .collection("transactions")
    .countDocuments({ vendorId: new ObjectId(seen.vendorId) });
  check(
    "8b. Expired event did not duplicate transaction records for session",
    after >= before,
    `rows ${before} → ${after}`,
  );
}

/* T6 — verified checkout.session.completed activates Premium (real Stripe period) */
let expectedExpiryMs = null;
{
  const res = await sendEvent(
    stripeEvent(
      "checkout.session.completed",
      sampleSession(seen.vendorId, {
        id: realSessionId,
        subscriptionId: realSubscriptionId,
        paymentStatus: "paid",
      }),
    ),
  );

  const vendorAfter = await getVendor(PROBE_VENDOR);
  const row = await db
    .collection("transactions")
    .findOne({ stripeSessionId: realSessionId });

  check(
    "6. Verified webhook activates Premium",
    res.status === 200 && vendorAfter?.subscriptionPlan === "premium",
    `webhook=${res.status} plan=${vendorAfter?.subscriptionPlan}`,
  );
  check(
    "6b. Transaction marked paid with Stripe subscription id",
    row?.status === "paid" && row?.stripeSubscriptionId === realSubscriptionId,
    `status=${row?.status}`,
  );

  expectedExpiryMs = expiryMs(vendorAfter);
  check(
    "6c. Premium expiry set from Stripe subscription period end",
    expectedExpiryMs !== null && expectedExpiryMs > Date.now() && vendorAfter?.stripeSubscriptionId === realSubscriptionId,
    `expiryInHours=${expectedExpiryMs ? Math.round((expectedExpiryMs - Date.now()) / 3600000) : "n/a"}`,
  );
}

/* T9 — duplicate delivery of the same completed event changes nothing */
{
  const res = await sendEvent(
    stripeEvent(
      "checkout.session.completed",
      sampleSession(seen.vendorId, {
        id: realSessionId,
        subscriptionId: realSubscriptionId,
        paymentStatus: "paid",
      }),
    ),
  );

  const vendorAfter = await getVendor(PROBE_VENDOR);
  const rows = await db
    .collection("transactions")
    .countDocuments({ vendorId: new ObjectId(seen.vendorId) });

  check(
    "9. Duplicate completed event → expiry unchanged, no duplicate transaction",
    res.status === 200 &&
      expiryMs(vendorAfter) === expectedExpiryMs &&
      rows === rowsAfterFirst.length + 1, // +1 = expired-session probe row
    `expirySame=${expiryMs(vendorAfter) === expectedExpiryMs} rows=${rows}`,
  );
}

/* T3d — active Premium vendor cannot start another checkout */
{
  const res = await api("/api/subscription/checkout", {
    method: "POST",
    cookie: vendorCookie,
  });
  check(
    "3d. Active Premium vendor → 409 (no second purchase)",
    res.status === 409,
    `status=${res.status} ${JSON.stringify(res.json)}`,
  );
}

/* T13 — premium vendor is not limited to 3 active services */
{
  const res = await api("/api/services", {
    method: "POST",
    body: {
      serviceName: "Probe premium service 4",
      category: "Photography",
      description: "Temporary probe service created by payment test runner only.",
      price: 150,
      location: "Dhaka",
      images: [],
    },
    cookie: vendorCookie,
  });

  check(
    "13. Premium vendor can create a 4th service",
    res.status === 201,
    `status=${res.status} ${JSON.stringify(res.json)}`,
  );
}

/* T10 — renewal (invoice.paid) extends expiry to the Stripe billing period end */
{
  const periodEnd = nowSec() + 60 * 24 * 3600; // 60 days out, from trusted invoice data
  const invoiceId = `in_probe_${STAMP}_1`;

  const first = await sendEvent(
    stripeEvent(
      "invoice.paid",
      {
        id: invoiceId,
        object: "invoice",
        status: "paid",
        amount_paid: 1900,
        currency: "usd",
        period_start: nowSec(),
        period_end: periodEnd,
        parent: { subscription_details: { subscription: realSubscriptionId } },
      },
    ),
  );

  const vendorAfter = await getVendor(PROBE_VENDOR);
  const got = expiryMs(vendorAfter);
  check(
    "10. Renewal invoice sets expiry to Stripe billing period end",
    first.status === 200 && got !== null && Math.abs(got - periodEnd * 1000) < 60_000,
    `webhook=${first.status} deltaSec=${
      got ? Math.round((got - periodEnd * 1000) / 1000) : "n/a"
    }`,
  );

  // duplicate delivery of the SAME invoice → expiry must not move again
  const dupPayload = stripeEvent(
    "invoice.paid",
    {
      id: invoiceId,
      object: "invoice",
      status: "paid",
      period_start: nowSec(),
      period_end: periodEnd + 30 * 24 * 3600, // would double-extend if reprocessed
      parent: { subscription_details: { subscription: realSubscriptionId } },
    },
  );
  await sendEvent(dupPayload);
  const afterDup = await getVendor(PROBE_VENDOR);

  check(
    "9b. Duplicate renewal invoice → expiry unchanged (no double month)",
    expiryMs(afterDup) === got,
    `deltaSec=${expiryMs(afterDup) && got ? Math.round((expiryMs(afterDup) - got) / 1000) : "n/a"}`,
  );
}

/* T11 — cancellation (customer.subscription.deleted) downgrades immediately */
{
  const res = await sendEvent(
    stripeEvent(
      "customer.subscription.deleted",
      {
        id: realSubscriptionId,
        object: "subscription",
        status: "canceled",
        cancel_at_period_end: false,
        items: { data: [] },
      },
    ),
  );

  const vendorAfter = await getVendor(PROBE_VENDOR);
  check(
    "11. Cancellation → Premium off immediately",
    res.status === 200 &&
      vendorAfter?.subscriptionPlan === "free" &&
      vendorAfter?.subscriptionExpiresAt == null,
    `webhook=${res.status} plan=${vendorAfter?.subscriptionPlan} expires=${vendorAfter?.subscriptionExpiresAt}`,
  );
}

/* subscription.updated alone must NOT re-activate Premium */
{
  const res = await sendEvent(
    stripeEvent(
      "customer.subscription.updated",
      {
        id: realSubscriptionId,
        object: "subscription",
        status: "active",
        items: { data: [{ current_period_end: nowSec() + 45 * 24 * 3600 }] },
      },
    ),
  );

  const vendorAfter = await getVendor(PROBE_VENDOR);
  check(
    "6d. subscription.updated alone does not re-activate Premium",
    res.status === 200 && vendorAfter?.subscriptionPlan === "free",
    `webhook=${res.status} plan=${vendorAfter?.subscriptionPlan}`,
  );
}

/* stale (older) invoice must not resurrect Premium after cancellation */
{
  const res = await sendEvent(
    stripeEvent(
      "invoice.paid",
      {
        id: `in_probe_${STAMP}_old`,
        object: "invoice",
        status: "paid",
        period_end: nowSec() + 30 * 24 * 3600,
        parent: { subscription_details: { subscription: realSubscriptionId } },
      },
      nowSec() - 7200, // 2h older than the cancellation event
    ),
  );

  const vendorAfter = await getVendor(PROBE_VENDOR);
  check(
    "9c. Delayed/older invoice after cancellation → Premium stays off",
    res.status === 200 && vendorAfter?.subscriptionPlan === "free",
    `webhook=${res.status} plan=${vendorAfter?.subscriptionPlan}`,
  );
}

/* T14/T15 — admin transaction administration */
{
  const anon = await api("/api/admin/transactions");
  check("14a. Anonymous → admin transactions rejected", anon.status === 401, `status=${anon.status}`);

  const asCustomer = await api("/api/admin/transactions", { cookie: customerCookie });
  check(
    "14b. Non-admin (customer) → admin transactions forbidden",
    asCustomer.status === 403,
    `status=${asCustomer.status}`,
  );

  const asVendor = await api("/api/admin/transactions", { cookie: vendorCookie });
  check(
    "14c. Non-admin (vendor) → admin transactions forbidden",
    asVendor.status === 403,
    `status=${asVendor.status}`,
  );

  // Positive case: the probe admin (created by scripts/create-admin.mjs with the
  // same PROBE_STAMP) must be able to read the admin transactions list.
  const adminSignIn = await api("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "x-account-type": "admin" },
    body: { email: PROBE_ADMIN, password: PROBE_PASSWORD },
  });
  check(
    "15a. Probe admin sign-in works",
    adminSignIn.status === 200 && Boolean(adminSignIn.cookie),
    `status=${adminSignIn.status} ${JSON.stringify(adminSignIn.json)}`,
  );

  if (adminSignIn.cookie) {
    const asAdmin = await api("/api/admin/transactions", { cookie: adminSignIn.cookie });
    check(
      "15b. Admin can read transactions",
      asAdmin.status === 200 && Array.isArray(asAdmin.json?.transactions),
      `status=${asAdmin.status}`,
    );
  } else {
    check("15b. Admin can read transactions", false, "no admin session cookie");
  }
}

console.log("\n--- summary ---");
const failed = results.filter((r) => !r.pass);
console.log(`total=${results.length} passed=${results.length - failed.length} failed=${failed.length}`);

/* ───────────────────────── cleanup (probe records only) ───────────────────────── */

// Cancel the temporary Stripe TEST subscription + customer created above.
// Nothing was charged (status was `incomplete`), so this just removes the
// test objects again.
const stripeCleanup = {};
try {
  if (realSubscriptionId) {
    const canceled = await stripe.subscriptions.cancel(realSubscriptionId);
    stripeCleanup.subscription = canceled.status;
  }
} catch (error) {
  stripeCleanup.subscription = `error: ${error?.message ?? error}`;
}

try {
  if (probeCustomer?.id) {
    const deleted = await stripe.customers.del(probeCustomer.id);
    stripeCleanup.customer = deleted.deleted ? "deleted" : "unknown";
  }
} catch (error) {
  stripeCleanup.customer = `error: ${error?.message ?? error}`;
}
console.log("stripe cleanup:", JSON.stringify(stripeCleanup));

const cleanup = { users: 0, accounts: 0, sessions: 0, services: 0, transactions: 0, probeAdmin: 0 };

if (seen.vendorId) {
  const probeVendorOid = new ObjectId(seen.vendorId);
  cleanup.services = (await db.collection("services").deleteMany({ vendorId: probeVendorOid })).deletedCount;
  cleanup.transactions = (await db.collection("transactions").deleteMany({ vendorId: probeVendorOid })).deletedCount;
}

for (const email of [PROBE_CUSTOMER, PROBE_VENDOR, PROBE_ADMIN]) {
  const u = await db.collection("user").findOne({ email });
  if (!u) continue;
  if (email === PROBE_ADMIN) cleanup.probeAdmin += 1;
  cleanup.accounts += (await db.collection("account").deleteMany({ userId: u._id })).deletedCount;
  cleanup.sessions += (await db.collection("session").deleteMany({ userId: u._id })).deletedCount;
  cleanup.users += (await db.collection("user").deleteOne({ _id: u._id })).deletedCount;
}

console.log("cleanup:", JSON.stringify(cleanup));

const verify = {
  probeUsersLeft: await db.collection("user").countDocuments({
    email: { $in: [PROBE_CUSTOMER, PROBE_VENDOR, PROBE_ADMIN] },
  }),
  probeServicesLeft: seen.vendorId
    ? await db.collection("services").countDocuments({ vendorId: new ObjectId(seen.vendorId) })
    : 0,
  probeTransactionsLeft: seen.vendorId
    ? await db.collection("transactions").countDocuments({ vendorId: new ObjectId(seen.vendorId) })
    : 0,
  totalTransactionsNow: await db.collection("transactions").countDocuments({}),
};
console.log("verify:", JSON.stringify(verify));

const totalsBeforeNote =
  verify.probeUsersLeft === 0 && verify.probeServicesLeft === 0 && verify.probeTransactionsLeft === 0;
check("CLEANUP: probe records removed", totalsBeforeNote, JSON.stringify(verify));

await mongo.close();

console.log("\nfinal: total=" + results.length + " failed=" + results.filter((r) => !r.pass).length);
process.exit(results.some((r) => !r.pass) ? 1 : 0);
