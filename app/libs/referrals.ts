import Order from "@/models/order";
import ReferralReward from "@/models/referralReward";
import User from "@/models/User";

const COMPLETED_STATUSES = [
  "delivered",
  "delivery_confirmed",
  "delivered_by_courier",
];

function isIbadan(value?: string) {
  return value?.trim().toLowerCase().includes("ibadan") ?? false;
}

export async function ensureReferralRewardForCustomer(customerId: string) {
  const customer = await User.findById(customerId).select("referredBy").lean();
  if (!customer?.referredBy) return;

  const existing = await ReferralReward.exists({ referredCustomer: customerId });
  if (existing) return;

  const orders = await Order.find({
    customer: customerId,
    paymentStatus: "paid",
    status: { $in: COMPLETED_STATUSES },
    serviceType: { $in: ["local", "interstate"] },
  })
    .select("serviceType pickup dropoff")
    .lean();
  const count = orders.filter(
    (order) =>
      order.serviceType === "interstate" ||
      (order.serviceType === "local" &&
        isIbadan(order.pickup?.city) &&
        isIbadan(order.dropoff?.city))
  ).length;
  if (count < 5) return;

  try {
    await ReferralReward.create({
      referrer: customer.referredBy,
      referredCustomer: customerId,
      eligibleDeliveryCount: count,
      amountKobo: 500_000,
      status: "pending",
    });
  } catch (error) {
    if (!(error && typeof error === "object" && "code" in error && error.code === 11000)) {
      throw error;
    }
  }
}
