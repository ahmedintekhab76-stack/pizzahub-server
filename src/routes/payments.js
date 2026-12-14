import { Router } from "express";
import Stripe from "stripe";
import { transactions, users } from "../db.js";
import { requireRole, verifyToken } from "../auth.js";
import { downgradeVendor } from "../subscription.js";
import { HttpError, isPremium, toId } from "../helpers.js";

const router = Router();
let stripeClient;
const stripe = () => (stripeClient ??= new Stripe(process.env.STRIPE_SECRET_KEY));

// Create a Stripe Checkout page for the logged-in vendor only
router.post("/checkout", verifyToken, requireRole("vendor"), async (req, res) => {
  if (isPremium(req.user)) throw new HttpError(409, "You already have an active Premium plan");
  const clientUrl = process.env.CLIENT_URL.replace(/\/$/, "");
  const vendorId = String(req.user._id); // taken from the token, never from the request body

  const session = await stripe().checkout.sessions.create({
    mode: "subscription",
    customer_email: req.user.email,
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: "usd",
          unit_amount: Number(process.env.PREMIUM_PRICE_CENTS || 1999),
          recurring: { interval: "month" },
          product_data: { name: "PizzaHub Premium (monthly)" },
        },
      },
    ],
    metadata: { vendorId },
    subscription_data: { metadata: { vendorId } },
    success_url: `${clientUrl}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${clientUrl}/payment/cancel`,
  });
  res.json({ url: session.url });
});

// The success page only READS the result. Premium is activated by the webhook.
router.get("/status/:sessionId", verifyToken, requireRole("vendor"), async (req, res) => {
  const record = await transactions.findOne({
    stripeSessionId: req.params.sessionId,
    vendorId: req.user._id,
  });
  res.json({ status: record?.status || "processing", amount: record?.amount ?? null });
});

// Stop auto-renewal. Premium stays until the paid period ends.
router.post("/cancel", verifyToken, requireRole("vendor"), async (req, res) => {
  if (!req.user.stripeSubscriptionId) throw new HttpError(400, "No active subscription");
  await stripe().subscriptions.update(req.user.stripeSubscriptionId, { cancel_at_period_end: true });
  await users.updateOne({ _id: req.user._id }, { $set: { cancelAtPeriodEnd: true } });
  res.json({ message: "Subscription will end after the current period" });
});

// End date of the paid period
async function periodEnd(subscriptionId) {
  const sub = await stripe().subscriptions.retrieve(subscriptionId);
  const seconds = sub.items.data[0].current_period_end ?? sub.current_period_end;
  return new Date(seconds * 1000);
}

// Save a payment record once (Stripe can send the same event again)
function saveTransaction(key, data) {
  return transactions.updateOne(
    { stripeSessionId: key },
    { $set: data, $setOnInsert: { stripeSessionId: key, createdAt: new Date() } },
    { upsert: true }
  );
}

async function activate(vendorId, subscriptionId) {
  await users.updateOne(
    { _id: vendorId },
    {
      $set: {
        subscriptionPlan: "premium",
        subscriptionExpiresAt: await periodEnd(subscriptionId),
        stripeSubscriptionId: subscriptionId,
        cancelAtPeriodEnd: false,
      },
    }
  );
}

// Stripe calls this URL. The signature proves the request really came from Stripe.
export async function webhook(req, res) {
  let event;
  try {
    event = stripe().webhooks.constructEvent(
      req.body,
      req.headers["stripe-signature"],
      process.env.STRIPE_WEBHOOK_SECRET
    );
  } catch {
    throw new HttpError(400, "Invalid webhook signature");
  }

  const object = event.data.object;

  if (event.type === "checkout.session.completed" && object.payment_status === "paid") {
    const vendorId = toId(object.metadata.vendorId);
    await activate(vendorId, object.subscription);
    await saveTransaction(object.id, {
      vendorId,
      plan: "premium",
      amount: object.amount_total / 100,
      currency: object.currency,
      stripeSubscriptionId: object.subscription,
      status: "paid",
    });
  }

  // Monthly renewal (success or failure)
  if (["invoice.paid", "invoice.payment_failed"].includes(event.type) && object.billing_reason === "subscription_cycle") {
    const subscriptionId = object.parent?.subscription_details?.subscription || object.subscription;
    const vendor = await users.findOne({ stripeSubscriptionId: subscriptionId });
    if (vendor) {
      const paid = event.type === "invoice.paid";
      if (paid) await activate(vendor._id, subscriptionId);
      await saveTransaction(object.id, {
        vendorId: vendor._id,
        plan: "premium",
        amount: (paid ? object.amount_paid : object.amount_due) / 100,
        currency: object.currency,
        stripeSubscriptionId: subscriptionId,
        status: paid ? "paid" : "failed",
      });
    }
  }

  // Cancelled or expired subscription
  if (event.type === "customer.subscription.deleted") {
    const vendor = await users.findOne({ stripeSubscriptionId: object.id });
    if (vendor) await downgradeVendor(vendor._id);
  }

  res.json({ received: true });
}

export default router;
