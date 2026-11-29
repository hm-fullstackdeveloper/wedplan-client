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

/**
 * একমাত্র place যেখানে Premium activate হয় — আর শুধু verified webhook থেকে।
 *
 * Idempotency: transaction ইতিমধ্যে `paid` হলে কিছুই করা হয় না।
 * তাই Stripe একই event বারবার পাঠালে subscription expiry বাড়বে না
 * (replay দিয়ে free month জোগানো যায় না)।
 */
async function activatePremium(session: Stripe.Checkout.Session) {
  const existing = await transactionsCollection().findOne({
    stripeSessionId: session.id,
  });

  if (existing?.status === "paid") {
    return;
  }

  const vendorId = toObjectId(
    String(session.metadata?.vendorId ?? session.client_reference_id ?? ""),
  );

  if (!vendorId) {
    return;
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + MONTH_MS);

  await usersCollection().updateOne(
    { _id: vendorId },
    {
      $set: {
        subscriptionPlan: "premium",
        subscriptionExpiresAt: expiresAt,
        updatedAt: now,
      },
    },
  );

  const subscriptionId =
    typeof session.subscription === "string" ? session.subscription : "";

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
      },
    },
  );
}

/**
 * Renewal — প্রতি মাসে Stripe নতুন invoice charge করলে expiry এক মাস বাড়ে।
 *
 * - আমাদের subscription না হলে (transaction নেই) কিছুই হয় না।
 * - একটাই invoice একবারই কাজ করে (`stripeInvoiceId` dedup) — replay safe।
 * - expiry শেষ হয়ে গেলে নতুন করে এখন থেকে গোনা হয়, ফেরা হয় না।
 */
async function extendPremiumForInvoice(invoice: Stripe.Invoice) {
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

  const vendorId = toObjectId(String(transaction.vendorId ?? ""));

  if (!vendorId) {
    return;
  }

  const vendor = await usersCollection().findOne({ _id: vendorId });

  if (!vendor) {
    return;
  }

  const now = Date.now();
  const current = vendor.subscriptionExpiresAt
    ? new Date(String(vendor.subscriptionExpiresAt)).getTime()
    : 0;

  const base = Number.isFinite(current) && current > now ? current : now;

  await usersCollection().updateOne(
    { _id: vendorId },
    {
      $set: {
        subscriptionPlan: "premium",
        subscriptionExpiresAt: new Date(base + MONTH_MS),
        updatedAt: new Date(now),
      },
    },
  );

  await transactionsCollection().updateOne(
    { stripeSubscriptionId: subscriptionId },
    {
      $set: {
        stripeInvoiceId: invoice.id,
        status: "paid",
        paidAt: new Date(now),
        updatedAt: new Date(now),
      },
    },
  );
}

async function markSessionFailed(session: Stripe.Checkout.Session) {
  await transactionsCollection().updateOne(
    { stripeSessionId: session.id },
    {
      $set: {
        status: "failed",
        updatedAt: new Date(),
      },
    },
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
          await activatePremium(session);
        }

        break;
      }

      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        await activatePremium(session);
        break;
      }

      case "checkout.session.async_payment_failed":
      case "checkout.session.expired": {
        const session = event.data.object as Stripe.Checkout.Session;
        await markSessionFailed(session);
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        await extendPremiumForInvoice(invoice);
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

        if (vendorId) {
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
