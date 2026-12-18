import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import { PaystackConfigurationError, verifyPaystackTransaction } from "@/libs/paystack";
import Order from "@/models/order";
import { ensureReferralRewardForCustomer } from "@/libs/referrals";

const verifySchema = z.object({
  reference: z.string().min(1).max(100),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Only customers can verify their payments." }, { status: 403 });
  }

  const parsed = verifySchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payment reference." }, { status: 400 });
  }
  await connectDB();
  const { id } = await params;
  const order = await Order.findOne({
    _id: id,
    customer: auth.userId,
    paymentMethod: "paystack",
    paymentReference: parsed.data.reference,
  });
  if (!order) {
    return NextResponse.json({ error: "Payment does not belong to this order." }, { status: 404 });
  }
  if (order.paymentStatus === "paid") {
    return NextResponse.json({ success: true, alreadyPaid: true });
  }
  if (!["pending", "failed", "abandoned"].includes(order.paymentStatus)) {
    return NextResponse.json({ error: "This order cannot accept payment." }, { status: 409 });
  }
  if (!order.price || !Number.isSafeInteger(order.price)) {
    return NextResponse.json({ error: "This order does not have a payable price." }, { status: 409 });
  }

  try {
    const payment = await verifyPaystackTransaction(parsed.data.reference);
    if (
      payment.status !== "success" ||
      payment.currency !== "NGN" ||
      payment.amount !== order.price * 100 ||
      payment.reference !== order.paymentReference
    ) {
      return NextResponse.json({ error: "Paystack payment does not match the order." }, { status: 409 });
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
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof PaystackConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Paystack order payment verification failed", error);
    return NextResponse.json({ error: "Could not verify the order payment." }, { status: 502 });
  }
}
