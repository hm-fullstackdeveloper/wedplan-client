import Stripe from "stripe";
import { NextResponse } from "next/server";

import { authenticate, forbidden, serverError } from "@/lib/api-auth";
import { premiumIsActive } from "@/lib/authz";
import {
  toObjectId,
  transactionsCollection,
  usersCollection,
} from "@/lib/collections";

export const runtime = "nodejs";

/**
 * POST /api/subscription/checkout
 * শুধু vendor নিজের Premium subscription শুরু করতে পারবে।
 * এখানে কোনো premium activate হয় না — শুধু Stripe checkout session তৈরি হয়।
 * Premium কি active সেটা `premiumIsActive` দেখায় (একই নিয়ম সব জায়গায়)।
 */
export async function POST(request: Request) {
  try {
    const auth = await authenticate(request, ["vendor"]);

    if (auth.error) {
      return auth.error;
    }

    const secretKey = process.env.STRIPE_SECRET_KEY;
    const priceId = process.env.STRIPE_PREMIUM_PRICE_ID;

    if (!secretKey || !priceId) {
      return NextResponse.json(
        {
          error:
            "Stripe is not configured. Add STRIPE_SECRET_KEY and STRIPE_PREMIUM_PRICE_ID to .env.",
        },
        { status: 503 },
      );
    }

    const vendorId = toObjectId(auth.user.id);

    if (!vendorId) {
      return NextResponse.json(
        { error: "Invalid vendor account." },
        { status: 400 },
      );
    }

    const vendor = await usersCollection().findOne({ _id: vendorId });

    if (!vendor) {
      return forbidden("Vendor account not found.");
    }

    if (
      premiumIsActive({
        subscriptionPlan: vendor.subscriptionPlan,
        subscriptionExpiresAt: vendor.subscriptionExpiresAt,
      })
    ) {
      return NextResponse.json(
        { error: "Your Premium plan is already active." },
        { status: 409 },
      );
    }

    const origin = new URL(request.url).origin;
    const stripe = new Stripe(secretKey);

    // Repeat click / refresh-এ নতুন করে session ও নতুন pending transaction তৈরি
    // হওয়া যাবে না। আগের pending row-র Stripe session এখনো open থাকলে
    // সেই একই checkout link ফেরত — এক vendor-এর জন্য একটাই open session।
    const pending = await transactionsCollection().findOne(
      {
        vendorId,
        status: "pending",
        stripeSessionId: { $exists: true, $ne: "" },
      },
      { sort: { createdAt: -1 } },
    );

    if (pending?.stripeSessionId) {
      try {
        const existingSession = await stripe.checkout.sessions.retrieve(
          String(pending.stripeSessionId),
        );

        if (existingSession.status === "open" && existingSession.url) {
          return NextResponse.json({ url: existingSession.url });
        }
        // expired/complete হলে নিচে নতুন session তৈরি হবে; পুরনো row-র status
        // Stripe নিজের `checkout.session.expired` webhook দিয়ে ঠিক হবে।
      } catch {
        // Session Stripe-তে আর নেই (মুছে ফেলা/পুরনো) — নতুন দিয়ে শুরু।
      }
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: typeof vendor.email === "string" ? vendor.email : undefined,
      client_reference_id: String(vendorId),
      metadata: {
        vendorId: String(vendorId),
        plan: "premium",
      },
      success_url: `${origin}/vendor/subscription?status=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/vendor/subscription?status=cancelled`,
    });

    // string বা expanded object — দুটোই আসতে পারে; renewal event এই id দিয়েই
    // vendor-কে খুঁজে বের করবে, তাই খালি রাখা চলবে না।
    const subscription =
      session.subscription as string | { id?: string } | null;
    const subscriptionId =
      typeof subscription === "string"
        ? subscription
        : subscription?.id ?? "";

    await transactionsCollection().insertOne({
      vendorId,
      plan: "premium",
      amount: (session.amount_total ?? 1900) / 100,
      currency: session.currency ?? "usd",
      stripeSessionId: session.id,
      stripeSubscriptionId: subscriptionId,
      // Webhook verified না হওয়া পর্যন্ত pending।
      status: "pending",
      createdAt: new Date(),
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    return serverError(error);
  }
}
