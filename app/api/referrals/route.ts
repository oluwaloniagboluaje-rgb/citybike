import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import User from "@/models/User";
import Order from "@/models/order";
import ReferralReward from "@/models/referralReward";
import { ensureReferralRewardForCustomer } from "@/libs/referrals";

function isIbadan(value?: string) {
  return value?.trim().toLowerCase().includes("ibadan") ?? false;
}

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Only customers can view referrals." }, { status: 403 });
  }

  await connectDB();
  const user = await User.findById(auth.userId).select("referralCode").lean();
  if (!user) return NextResponse.json({ error: "Account not found." }, { status: 404 });

  const referralCode = user.referralCode?.trim() || user._id.toString().toUpperCase();

  const referredUsers = await User.find({ referredBy: auth.userId, role: "customer" })
    .select("name createdAt")
    .lean();
  const referredIds = referredUsers.map((referred) => referred._id);
  const qualifyingOrders = referredIds.length
    ? await Order.find({
        customer: { $in: referredIds },
        paymentStatus: "paid",
        status: { $in: ["delivered", "delivery_confirmed", "delivered_by_courier"] },
        serviceType: { $in: ["local", "interstate"] },
      })
        .select("customer serviceType pickup dropoff")
        .lean()
    : [];

  const progress = new Map<string, number>();
  for (const order of qualifyingOrders) {
    const isEligible =
      order.serviceType === "interstate" ||
      (order.serviceType === "local" &&
        isIbadan(order.pickup?.city) &&
        isIbadan(order.dropoff?.city));
    if (isEligible) {
      const id = order.customer.toString();
      progress.set(id, (progress.get(id) ?? 0) + 1);
    }
  }

  for (const referred of referredUsers) {
    await ensureReferralRewardForCustomer(referred._id.toString());
  }
  const updatedRewards = await ReferralReward.find({ referrer: auth.userId })
    .sort({ createdAt: -1 })
    .populate("referredCustomer", "name")
    .select("referredCustomer eligibleDeliveryCount amountKobo status reviewNote createdAt")
    .lean();

  return NextResponse.json({
    referralCode,
    referrals: referredUsers.map((referred) => ({
      name: referred.name,
      completedDeliveries: progress.get(referred._id.toString()) ?? 0,
    })),
    rewards: updatedRewards,
  });
}
