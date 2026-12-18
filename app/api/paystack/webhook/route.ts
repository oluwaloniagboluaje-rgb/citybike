import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import {
  completeWalletTopUp,
  isValidPaystackSignature,
  PaystackConfigurationError,
  verifyPaystackTransaction,
} from "@/libs/paystack";
import Order from "@/models/order";
import WalletTransaction from "@/models/walletTransaction";
import { ensureReferralRewardForCustomer } from "@/libs/referrals";

const webhookSchema = z.object({
  event: z.string(),
  data: z.object({
    reference: z.string(),
  }),
});

export async function POST(req: NextRequest) {
  const body = await req.text();
  try {
    if (!isValidPaystackSignature(body, req.headers.get("x-paystack-signature"))) {
      return NextResponse.json({ error: "Invalid webhook signature." }, { status: 401 });
    }
  } catch (error) {
    if (error instanceof PaystackConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    throw error;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return NextResponse.json({ error: "Invalid webhook body." }, { status: 400 });
  }
  const parsed = webhookSchema.safeParse(payload);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid webhook event." }, { status: 400 });
  }
  if (parsed.data.event !== "charge.success") {
    return NextResponse.json({ received: true });
  }

  await connectDB();
  const transaction = await WalletTransaction.findOne({
    reference: parsed.data.data.reference,
    type: "top_up",
    status: "pending",
  }).lean();
  try {
    if (!transaction) {
      const order = await Order.findOne({
        paymentReference: parsed.data.data.reference,
        paymentMethod: "paystack",
        paymentStatus: { $in: ["pending", "failed", "abandoned"] },
      });
      if (!order) return NextResponse.json({ received: true });
      const payment = await verifyPaystackTransaction(order.paymentReference!);
      if (
        payment.status !== "success" ||
        payment.currency !== "NGN" ||
        payment.amount !== (order.price ?? 0) * 100 ||
        payment.reference !== order.paymentReference
      ) {
        return NextResponse.json(
          { error: "Verified payment does not match the order." },
          { status: 409 }
        );
      }
      order.paymentStatus = "paid";
      await order.save();
      if (["delivered", "delivery_confirmed", "delivered_by_courier"].includes(order.status)) {
        try {
          await ensureReferralRewardForCustomer(order.customer.toString());
        } catch (referralError) {
          console.error("Could not update referral delivery progress:", referralError);
        }
      }
      return NextResponse.json({ received: true });
    }

    const payment = await verifyPaystackTransaction(transaction.reference);
    if (
      payment.status !== "success" ||
      payment.currency !== "NGN" ||
      payment.amount !== transaction.amountKobo ||
      payment.reference !== transaction.reference
    ) {
      return NextResponse.json(
        { error: "Verified payment does not match the wallet top-up." },
        { status: 409 }
      );
    }
    await completeWalletTopUp(payment.reference, payment.amount);
    return NextResponse.json({ received: true });
  } catch (error) {
    if (error instanceof PaystackConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Paystack wallet webhook processing failed", error);
    return NextResponse.json(
      { error: "Could not process Paystack webhook." },
      { status: 502 }
    );
  }
}
