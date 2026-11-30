import Stripe from "stripe";
import { NextResponse } from "next/server";

import {
  toObjectId,
  transactionsCollection,
  usersCollection,
} from "@/lib/collections";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

/** Checkout.Session.invoice — string বা object দুটোই আসতে পারে। */
function firstInvoiceId(invoice: Stripe.Checkout.Session["invoice"]): string {
  if (typeof invoice === "string") {
    return invoice;
  }

  return invoice?.id ?? "";
}

/** Invoice → subscription id (stripe v23: parent.subscription_details). */
function invoiceSubscriptionId(invoice: Stripe.Invoice): string {
  const subscription = invoice.parent?.subscription_details?.subscription;

  if (typeof subscription === "string") {
    return subscription;
  }

  return subscription?.id ?? "";
}

/** Checkout.Session.subscription — string বা expanded object দুটোই আসতে পারে। */
function checkoutSubscriptionId(
  subscription: Stripe.Checkout.Session["subscription"],
): string {
  if (typeof subscription === "string") {
    return subscription;
  }

  return subscription?.id ?? "";
}

/**
 * এই vendor-এর "বর্তমান subscription" কোনটা — premium activate-এর সময়
 * vendor-এর নিজের document-এ সেট হয় (`stripeSubscriptionId`), আর কখনো
 * clear হয় না (এটা "যে subscription দিয়ে শেষ premium এসেছে" — record)।
 *
 * এর কারণ: পুরনো subscription-এর দেরি/পুনরায় আসা event (একই timestamp-এ
 * redelivery সহ stale guard-ও ধরতে পারে না) আগে ভুলভাবে নতুন subscription-কে
 * downgrade করত বা expiry বাড়াত। এখন শুধু নিজের current subscription-এর event
 * vendor state বদলাতে পারে।
 *
 * পুরনো data-তে pointer নেই — তখন আগের (legacy) নিয়মই চলে: শুধু নিজের
 * transaction row ধরা পড়লেই কাজ হবে।
 */
function isCurrentSubscription(
  user: unknown,
  subscriptionId: string,
): boolean {
  const current = (
    user as { stripeSubscriptionId?: unknown } | null | undefined
  )?.stripeSubscriptionId;

  return !current || current === subscriptionId;
}

/**
 * Stripe-এর আসল subscription billing period end — activate-এর expiry এখান থেকে
 * আসে (fixed ৩০ দিন নয়); ছোট/বড় মাস, yearly plan সবই ঠিক থাকে।
 *
 * Lookup ব্যর্থ হলে premium activate আটকানো হয় না — event তো verified, তাই
 * ৩০ দিন fallback দিয়ে activate হয় এবং পরের `customer.subscription.updated`
 * event আসল period end দিয়ে আবার মিলিয়ে দেয়।
 */
async function subscriptionPeriodEndOr(
  stripe: Stripe,
  subscriptionId: string,
  activatedAt: Date,
): Promise<Date> {
  const fallback = new Date(activatedAt.getTime() + MONTH_MS);

  if (!subscriptionId) {
    return fallback;
  }

  try {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    const periodEnd = subscription.items?.data?.[0]?.current_period_end;

    if (typeof periodEnd === "number" && Number.isFinite(periodEnd)) {
      const expiresAt = new Date(periodEnd * 1000);

      if (expiresAt.getTime() > activatedAt.getTime()) {
        return expiresAt;
      }
    }
  } catch (error) {
    console.error("Could not read Stripe subscription period:", error);
  }

  return fallback;
}

/**
 * Delayed / reordered webhook প্রতিরোধ।
 *
 * Stripe একই subscription-এর ঘটনা সাধারণত ক্রমমতো পাঠায়, কিন্তু retry বা
 * duplicate delivery-তে পুরোনো event নতুন event-এর পরেও আসতে পারে। তখন
 * পুরোনো `unpaid`/`canceled` event নতুন করে প্রদত্ত vendor-কে ভুলভাবে
 * downgrade করত, বা পুরোনো `invoice.paid` আবার premium ফিরিয়ে আনত।
 *
 * প্রতিটি subscription-scoped event তাই আগের সবচেয়ে নতুন event-এর
 * `created` টাইমস্ট্যাম্পের সাথে মেলানো হয় — পুরোনো হলে সেই event-এর
 * state change করা হয় না (200 ফেরত হয়, তাই Stripe retry বন্ধ হয়)।
 * সমান টাইমস্ট্যাম্প (একই সেকেন্ড) পুরোনো ধরা হয় না।
 */
function isStaleEvent(row: unknown, event: Stripe.Event): boolean {
  const seen = (row as { stripeLastEventAt?: unknown } | null | undefined)
    ?.stripeLastEventAt;

  return (
    typeof seen === "number" &&
    typeof event.created === "number" &&
    event.created < seen
  );
}

/**
 * একমাত্র place যেখানে Premium activate হয় — আর শুধু verified webhook থেকে।
 *
 * Idempotency: transaction ইতিমধ্যে `paid` হলে কিছুই করা হয় না।
 * তাই Stripe একই event বারবার পাঠালে subscription expiry বাড়বে না
 * (replay দিয়ে free month জোগানো যায় না)।
 */
async function activatePremium(
  session: Stripe.Checkout.Session,
  event: Stripe.Event,
  stripe: Stripe,
) {
  // শুধু আমাদের নিজের subscription checkout — অন্য mode-র Stripe session
  // কখনো premium activate করতে পারবে না।
  if (session.mode !== "subscription") {
    return;
  }

  const existing = await transactionsCollection().findOne({
    stripeSessionId: session.id,
  });

  if (existing?.status === "paid") {
    return;
  }

  if (isStaleEvent(existing, event)) {
    return;
  }

  const vendorId = toObjectId(
    String(session.metadata?.vendorId ?? session.client_reference_id ?? ""),
  );

  if (!vendorId) {
    return;
  }

  // metadata vendorId আমরাই রেখেছি; তবু ভুল id (customer/admin) পেলে premium
  // ওঠবে না — role আগে মিলিয়ে দেখা হয়। vendor না থাকলে কিছুই লেখা হয় না,
  // তাই transaction paid হয় না এবং Stripe retry-তে আবার চেষ্টা হয়।
  const vendor = await usersCollection().findOne({ _id: vendorId });

  if (!vendor || (typeof vendor.role === "string" && vendor.role !== "vendor")) {
    console.error("[stripe-webhook] session without a vendor user:", session.id);
    return;
  }

  const subscriptionId = checkoutSubscriptionId(session.subscription);

  const now = new Date();
  const expiresAt = await subscriptionPeriodEndOr(stripe, subscriptionId, now);

  await usersCollection().updateOne(
    { _id: vendorId },
    {
      $set: {
        subscriptionPlan: "premium",
        subscriptionExpiresAt: expiresAt,
        // vendor-এর current subscription pointer — এরপর পুরনো subscription-এর
        // delayed/redelivered event এই vendor-কে ছুঁতে পারবে না।
        ...(subscriptionId ? { stripeSubscriptionId: subscriptionId } : {}),
        updatedAt: now,
      },
    },
  );

  // upsert: transaction row না থাকলেও এখানে তৈরি হয় — নাহলে premium activate
  // হলেও কোনো record থাকত না, আর renewal/cancellation event কখনোই
  // vendor-এর সাথে মেলত না (এমনিতে সব open session-এ আগেই row থাকে)।
  await transactionsCollection().updateOne(
    { stripeSessionId: session.id },
    {
      $set: {
        status: "paid",
        stripeSubscriptionId: subscriptionId,
        // প্রথম invoice এখানেই রেকর্ড হয়, তাই সেই invoice আবার
        // renewal হিসেবে গোনা হবে না (double extension বন্ধ)।
        stripeInvoiceId: firstInvoiceId(session.invoice),
        amount:
          session.amount_total !== null && session.amount_total !== undefined
            ? session.amount_total / 100
            : 19,
        currency: session.currency ?? "usd",
        paidAt: now,
        updatedAt: now,
        // পরবর্তী subscription event যেন এইটার আগের হয় — stale guard-এর জন্য।
        stripeLastEventAt: event.created,
      },
      $setOnInsert: {
        vendorId,
        plan: "premium",
        createdAt: now,
      },
    },
    { upsert: true },
  );
}

/**
 * Renewal — প্রতি মাসে Stripe নতুন invoice charge করলে expiry এক মাস বাড়ে।
 *
 * - আমাদের subscription না হলে (transaction নেই) কিছুই হয় না।
 * - একটাই invoice একবারই কাজ করে (`stripeInvoiceId` dedup) — replay safe।
 * - expiry শেষ হয়ে গেলে নতুন করে এখন থেকে গোনা হয়, ফেরা হয় না।
 */
async function extendPremiumForInvoice(invoice: Stripe.Invoice, event: Stripe.Event) {
  const subscriptionId = invoiceSubscriptionId(invoice);

  if (!subscriptionId || !invoice.id) {
    return;
  }

  const transaction = await transactionsCollection().findOne({
    stripeSubscriptionId: subscriptionId,
  });

  if (!transaction) {
    return;
  }

  if (transaction.stripeInvoiceId === invoice.id) {
    return;
  }

  // বাতিল বা unpaid হওয়ার পরে দেরিতে আসা পুরোনো invoice — premium ফিরানো যাবে না।
  if (isStaleEvent(transaction, event)) {
    return;
  }

  const vendorId = toObjectId(String(transaction.vendorId ?? ""));

  if (!vendorId) {
    return;
  }

  const vendor = await usersCollection().findOne({ _id: vendorId });

  if (!vendor) {
    return;
  }

  // vendor অন্য (নতুন) subscription-এ premium থাকলে পুরোনো subscription-এর
  // দেরি পাওয়া invoice তাকে ছুঁতে পারবে না — এক extra month যোগ হয়ে যেত।
  if (!isCurrentSubscription(vendor, subscriptionId)) {
    return;
  }

  const now = Date.now();
  const current = vendor.subscriptionExpiresAt
    ? new Date(String(vendor.subscriptionExpiresAt)).getTime()
    : 0;

  const base = Number.isFinite(current) && current > now ? current : now;

  // মাসে সবসময় ৩০ দিন নয় — Stripe invoice-এর নিজের billing period end
  // (যেমন ২৮/৩১ দিনের মাস, বা বছরের plan) থাকলে সেটাই source of truth।
  // না থাকলে বা অতীতমুখী হলে আগের ৩০-দিনের নিয়ম fallback হিসেবে থাকে।
  const stripePeriodEnd =
    typeof invoice.period_end === "number" && Number.isFinite(invoice.period_end)
      ? invoice.period_end * 1000
      : 0;

  const nextExpiry = stripePeriodEnd > now ? stripePeriodEnd : base + MONTH_MS;

  // একটাই invoice একবারই process হবে — atomic claim ($ne filter), তাই
  // duplicate/concurrent delivery-তে expiry দুবার বাড়বে না। claim আগে,
  // vendor update পরে; claim-এর পরে vendor write ব্যর্থ হলে retry আটকানো
  // হয়, কিন্তু ঠিক তারপরই আসা `customer.subscription.updated` event
  // Stripe-এর নিজের period end দিয়ে expiry ঠিক করে দেয়।
  const claim = await transactionsCollection().updateOne(
    {
      stripeSubscriptionId: subscriptionId,
      stripeInvoiceId: { $ne: invoice.id },
    },
    {
      $set: {
        stripeInvoiceId: invoice.id,
        status: "paid",
        paidAt: new Date(now),
        updatedAt: new Date(now),
        stripeLastEventAt: event.created,
      },
    },
  );

  if (claim.matchedCount === 0) {
    return;
  }

  await usersCollection().updateOne(
    { _id: vendorId },
    {
      $set: {
        subscriptionPlan: "premium",
        subscriptionExpiresAt: new Date(nextExpiry),
        updatedAt: new Date(now),
      },
    },
  );
}

/**
 * `customer.subscription.updated` — Stripe subscription status দিয়ে
 * MongoDB-র vendor subscription মেলানো হয়।
 *
 * - `canceled` / `unpaid` / `incomplete_expired` → premium বন্ধ (Stripe-এর
 *   নিজের সিদ্ধান্ত অনুযায়ী; এগুলোই শেষ অবস্থা)।
 * - `active` / `trialing` → expiry যদি এখনো premium থাকে, তাহলে Stripe-এর
 *   আসল billing period end দিয়ে মেলানো হয় (renewal-এর সময় ভুল থাকলেও
 *   এখানে ঠিক হয়ে যায়)। এখান থেকে কখনোই নতুন করে premium activate হয় না —
 *   activate শুধু `checkout.session.completed` / `invoice.paid` থেকে।
 * - `past_due` / `paused` / `incomplete` → paid period শেষ না হওয়া পর্যন্ত
 *   premium থাকে (payment retry চলাকালীন benefit কাটা যায় না); period end
 *   পর্যন্ত `cancel_at_period_end`-ও এভাবেই কাজ করে, তারপর Stripe
 *   `customer.subscription.deleted` পাঠায় — সেটাই downgrade করে।
 *
 * শুধু আমাদের নিজের (transactions collection-এ থাকা) subscription ছোঁয়।
 */
async function syncSubscriptionWithStripe(
  subscription: Stripe.Subscription,
  event: Stripe.Event,
) {
  const transaction = await transactionsCollection().findOne({
    stripeSubscriptionId: subscription.id,
  });

  if (!transaction) {
    return;
  }

  const vendorId = toObjectId(String(transaction.vendorId ?? ""));

  if (!vendorId) {
    return;
  }

  // পুরোনো (delayed) status event নতুন করে vendor state বদলাতে পারবে না।
  if (isStaleEvent(transaction, event)) {
    return;
  }

  const vendor = await usersCollection().findOne({ _id: vendorId });

  // vendor-এর current subscription এটা না হলে (re-subscribe করা/পুরনো
  // subscription) এই event vendor state বদলাতে পারবে না — বিশেষ করে
  // ভুলভাবে downgrade করা যাবে না।
  if (!vendor || !isCurrentSubscription(vendor, subscription.id)) {
    return;
  }

  const now = new Date();

  if (
    subscription.status === "canceled" ||
    subscription.status === "unpaid" ||
    subscription.status === "incomplete_expired"
  ) {
    await usersCollection().updateOne(
      { _id: vendorId },
      {
        $set: {
          subscriptionPlan: "free",
          subscriptionExpiresAt: null,
          updatedAt: now,
        },
      },
    );

    await transactionsCollection().updateOne(
      { _id: transaction._id },
      { $set: { stripeLastEventAt: event.created, updatedAt: now } },
    );

    return;
  }

  if (subscription.status !== "active" && subscription.status !== "trialing") {
    return;
  }

  const periodEnd = subscription.items?.data?.[0]?.current_period_end;

  if (typeof periodEnd !== "number" || !Number.isFinite(periodEnd)) {
    return;
  }

  const expiresAt = new Date(periodEnd * 1000);

  if (expiresAt.getTime() <= now.getTime()) {
    return;
  }

  await usersCollection().updateOne(
    { _id: vendorId, subscriptionPlan: "premium" },
    {
      $set: {
        subscriptionExpiresAt: expiresAt,
        updatedAt: now,
      },
    },
  );

  await transactionsCollection().updateOne(
    { _id: transaction._id },
    { $set: { stripeLastEventAt: event.created, updatedAt: now } },
  );
}

async function markSessionFailed(session: Stripe.Checkout.Session, event: Stripe.Event) {
  const vendorId = toObjectId(
    String(session.metadata?.vendorId ?? session.client_reference_id ?? ""),
  );

  const existing = await transactionsCollection().findOne({
    stripeSessionId: session.id,
  });

  // পুরোনো failed/expired event নতুন state নষ্ট করবে না।
  if (isStaleEvent(existing, event)) {
    return;
  }

  // `paid` হয়ে গেলে আর failed হওয়া যায় না — সফল payment-এর record মুছে
  // যাওয়ার কোনো কারণ নেই (completed session-এ Stripe expired পাঠায় না)।
  if (existing?.status === "paid") {
    return;
  }

  // Pending row থাকলে শুধু status বদলায়; row না থাকলে vendor চেনা যালে
  // নতুন failed record তৈরি হয় (orphan row বাদ দিতে vendor বাধ্যতামূলক)।
  await transactionsCollection().updateOne(
    { stripeSessionId: session.id },
    {
      $set: {
        status: "failed",
        updatedAt: new Date(),
        stripeLastEventAt: event.created,
      },
      ...(vendorId
        ? {
            $setOnInsert: {
              vendorId,
              plan: "premium",
              createdAt: new Date(),
              // orphan row-ও amount/currency রাখুক — Stripe session-এর নিজের
              // (trusted) মান, তাই admin history-তে সঠিক দেখাবে।
              ...(session.amount_total !== null &&
              session.amount_total !== undefined
                ? { amount: session.amount_total / 100 }
                : {}),
              ...(session.currency ? { currency: session.currency } : {}),
            },
          }
        : {}),
    },
    { upsert: Boolean(vendorId) },
  );
}

/**
 * POST /api/webhooks/stripe
 *
 * - এটাই একমাত্র জায়গা যেখানে Premium activate হয়।
 * - `stripe-signature` verify না হলে কোনো DB write হয় না (400 ফেরত)।
 * - Success URL / frontend থেকে কখনোই premium set করা যায় না।
 * - ঘটনা প্রতিটি idempotently হ্যান্ডল হয় (transaction status ও
 *   stripeInvoiceId dedup), তাই duplicate delivery নিরাপদ।
 */
export async function POST(request: Request) {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;

  if (!secretKey || !webhookSecret) {
    return NextResponse.json(
      { error: "Stripe webhook is not configured." },
      { status: 500 },
    );
  }

  const signature = request.headers.get("stripe-signature");

  if (!signature) {
    return NextResponse.json(
      { error: "Missing stripe-signature header." },
      { status: 400 },
    );
  }

  const payload = await request.text();
  const stripe = new Stripe(secretKey);

  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      payload,
      signature,
      webhookSecret,
    );
  } catch (error) {
    console.error("Stripe webhook signature verification failed:", error);
    return NextResponse.json(
      { error: "Invalid webhook signature." },
      { status: 400 },
    );
  }

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;

        if (session.payment_status === "paid") {
          await activatePremium(session, event, stripe);
        }

        break;
      }

      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        await activatePremium(session, event, stripe);
        break;
      }

      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        await markSessionFailed(session, event);
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        await extendPremiumForInvoice(invoice, event);
        break;
      }

      case "customer.subscription.updated": {
        // Renewal, cancel_at_period_end, unpaid ইত্যাদি status change —
        // Stripe ও MongoDB এখানে মেলে।
        const subscription = event.data.object as Stripe.Subscription;
        await syncSubscriptionWithStripe(subscription, event);
        break;
      }

      case "customer.subscription.deleted": {
        // Cancellation — premium সরাসরি বন্ধ, কোনো প্রতীক্ষা নেই।
        // Expired premium এর জন্য backend `premiumActive` প্রতিবার
        // subscriptionExpiresAt মিলিয়ে দেখে, তাই expiry-র পর benefit বন্ধ।
        const subscription = event.data.object as Stripe.Subscription;

        const transaction = await transactionsCollection().findOne({
          stripeSubscriptionId: subscription.id,
        });

        const vendorId = toObjectId(String(transaction?.vendorId ?? ""));

        // পুরোনো cancellation event নতুন করে premium কেটে দেবে না
        // (যেমন পুরোনো subscription-এর cancel নতুন renewal-এর পরে আসলে)।
        if (vendorId && transaction && !isStaleEvent(transaction, event)) {
          const vendor = await usersCollection().findOne({ _id: vendorId });

          // redelivered পুরনো cancellation — vendor যদি পরে নতুন subscription
          // নিয়ে premium থাকে, সেটাকে কেটে ফেলা যাবে না।
          if (!vendor || !isCurrentSubscription(vendor, subscription.id)) {
            break;
          }

          await usersCollection().updateOne(
            { _id: vendorId },
            {
              $set: {
                subscriptionPlan: "free",
                subscriptionExpiresAt: null,
                updatedAt: new Date(),
              },
            },
          );

          await transactionsCollection().updateOne(
            { _id: transaction._id },
            {
              $set: {
                stripeLastEventAt: event.created,
                updatedAt: new Date(),
              },
            },
          );
        }

        break;
      }

      default:
        break;
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error("Stripe webhook handling failed:", error);
    return NextResponse.json(
      { error: "Webhook handler failed." },
      { status: 500 },
    );
  }
}
