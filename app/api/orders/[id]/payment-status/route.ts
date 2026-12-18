import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import Order from "@/models/order";
import { getUserFromRequest } from "@/libs/auth";
import { z } from "zod";
import { ensureReferralRewardForCustomer } from "@/libs/referrals";

const paymentStatusSchema = z.object({
  paymentStatus: z.enum([
    "pending",
    "paid",
    "failed",
    "abandoned",
    "cancelled",
    "refunded",
  ]),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (auth.role !== "admin") {
    return NextResponse.json(
      { error: "Only admins can confirm payments" },
      { status: 403 }
    );
  }

  await connectDB();
  const { id } = await params;

  const body = await req.json();
  const parsed = paymentStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid input" },
      { status: 400 }
    );
  }

  const order = await Order.findById(id);

  if (!order) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  order.paymentStatus = parsed.data.paymentStatus;
  await order.save();

  if (
    parsed.data.paymentStatus === "paid" &&
    ["delivered", "delivery_confirmed", "delivered_by_courier"].includes(order.status)
  ) {
    try {
      await ensureReferralRewardForCustomer(order.customer.toString());
    } catch (referralError) {
      console.error("Could not update referral delivery progress:", referralError);
    }
  }

  return NextResponse.json({ order });
}