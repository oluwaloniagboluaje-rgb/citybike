import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest } from "@/libs/auth";
import { connectDB } from "@/libs/mongodb";
import Concern from "@/models/concern";
import NotificationRead from "@/models/notificationRead";
import Order from "@/models/order";
import ReferralReward from "@/models/referralReward";
import WalletTransaction from "@/models/walletTransaction";

type CustomerNotification = {
  id: string;
  type: "wallet" | "shipment" | "photo" | "payment" | "referral" | "concern";
  title: string;
  message: string;
  createdAt: string;
  href: string;
  read?: boolean;
};

const markReadSchema = z.object({
  notificationId: z.string().trim().min(1).max(250),
});

function toIsoDate(value: Date | string | undefined) {
  return value ? new Date(value).toISOString() : new Date().toISOString();
}

function readableStatus(value: string) {
  return value.replace(/_/g, " ");
}

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const [orders, walletTransactions, rewards, concerns] = await Promise.all([
    Order.find({ customer: auth.userId })
      .sort({ updatedAt: -1 })
      .limit(50)
      .select(
        "trackingNumber createdAt statusHistory dhlStatusHistory internationalStatusHistory pickupPhotoUrl pickupPhotoAt deliveryPhotoUrl deliveryPhotoAt price paymentStatus ukToNigeriaInvoice"
      )
      .lean(),
    WalletTransaction.find({ user: auth.userId })
      .sort({ createdAt: -1 })
      .limit(30)
      .select("type status amountKobo description createdAt")
      .lean(),
    ReferralReward.find({ referrer: auth.userId })
      .sort({ updatedAt: -1 })
      .limit(20)
      .select("status amountKobo createdAt reviewedAt")
      .lean(),
    Concern.find({
      customer: auth.userId,
      adminResponse: { $exists: true, $ne: "" },
    })
      .sort({ adminRespondedAt: -1 })
      .limit(20)
      .select("trackingNumber category adminResponse adminRespondedAt updatedAt")
      .lean(),
  ]);

  const notifications: CustomerNotification[] = [];
  for (const order of orders) {
    const orderHref = `/orders/${order._id}`;
    const trackingNumber = order.trackingNumber;
    notifications.push({
      id: `shipment-booked:${order._id}`,
      type: "shipment",
      title: "Shipment booked",
      message: `Shipment #${trackingNumber} was registered.`,
      createdAt: toIsoDate(order.createdAt),
      href: orderHref,
    });

    for (const [index, entry] of (order.statusHistory ?? []).entries()) {
      if (index === 0) continue;
      notifications.push({
        id: `order-status:${order._id}:${new Date(entry.at).getTime()}:${entry.status}`,
        type: "shipment",
        title: "Tracking update",
        message: `#${trackingNumber} · ${readableStatus(entry.status)}`,
        createdAt: toIsoDate(entry.at),
        href: orderHref,
      });
    }
    for (const entry of order.dhlStatusHistory ?? []) {
      notifications.push({
        id: `dhl-status:${order._id}:${new Date(entry.at).getTime()}:${entry.status}`,
        type: "shipment",
        title: "DHL tracking update",
        message: `#${trackingNumber} · ${readableStatus(entry.status)}`,
        createdAt: toIsoDate(entry.at),
        href: orderHref,
      });
    }
    for (const entry of order.internationalStatusHistory ?? []) {
      notifications.push({
        id: `international-status:${order._id}:${new Date(entry.at).getTime()}:${entry.status}`,
        type: "shipment",
        title: "International tracking update",
        message: `#${trackingNumber} · ${readableStatus(entry.status)}`,
        createdAt: toIsoDate(entry.at),
        href: orderHref,
      });
    }

    if (order.pickupPhotoUrl && order.pickupPhotoAt) {
      notifications.push({
        id: `order-photo:${order._id}:pickup:${new Date(order.pickupPhotoAt).getTime()}`,
        type: "photo",
        title: "Order image added",
        message: `A pickup image was added to #${trackingNumber}.`,
        createdAt: toIsoDate(order.pickupPhotoAt),
        href: orderHref,
      });
    }
    if (order.deliveryPhotoUrl && order.deliveryPhotoAt) {
      notifications.push({
        id: `order-photo:${order._id}:delivery:${new Date(order.deliveryPhotoAt).getTime()}`,
        type: "photo",
        title: "Order image added",
        message: `A delivery image was added to #${trackingNumber}.`,
        createdAt: toIsoDate(order.deliveryPhotoAt),
        href: orderHref,
      });
    }

    if (
      typeof order.price === "number" &&
      order.price > 0 &&
      ["pending", "failed", "abandoned"].includes(order.paymentStatus)
    ) {
      const requestDate = order.ukToNigeriaInvoice?.issuedAt ?? order.createdAt;
      notifications.push({
        id: `payment-request:${order._id}:${order.price}`,
        type: "payment",
        title: "Payment requested",
        message: `₦${order.price.toLocaleString("en-NG")} is due for #${trackingNumber}.`,
        createdAt: toIsoDate(requestDate),
        href: orderHref,
      });
    }
  }

  const walletTransactionLabels: Record<string, string> = {
    top_up: "Wallet top-up",
    delivery_payment: "Delivery wallet payment",
    referral_reward: "Referral wallet reward",
    refund: "Wallet refund",
  };
  for (const transaction of walletTransactions) {
    const transactionLabel =
      walletTransactionLabels[String(transaction.type)] || "Wallet transaction";
    notifications.push({
      id: `wallet:${transaction._id}:${transaction.status}`,
      type: "wallet",
      title: transactionLabel,
      message: `${transaction.description} · ${transaction.status} · ₦${(
        transaction.amountKobo / 100
      ).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`,
      createdAt: toIsoDate(transaction.createdAt),
      href: "/dashboard/customer#wallet-referrals",
    });
  }

  for (const reward of rewards) {
    notifications.push({
      id: `referral-reward:${reward._id}:${reward.status}`,
      type: "referral",
      title:
        reward.status === "approved"
          ? "Referral reward earned"
          : reward.status === "pending"
            ? "Referral reward pending"
            : "Referral reward update",
      message: `₦${(reward.amountKobo / 100).toLocaleString("en-NG")} · ${reward.status}`,
      createdAt: toIsoDate(reward.reviewedAt ?? reward.createdAt),
      href: "/dashboard/customer#wallet-referrals",
    });
  }

  for (const concern of concerns) {
    notifications.push({
      id: `concern-response:${concern._id}:${new Date(
        concern.adminRespondedAt ?? concern.updatedAt
      ).getTime()}`,
      type: "concern",
      title: "Response to your concern",
      message: `#${concern.trackingNumber} · ${concern.category}`,
      createdAt: toIsoDate(concern.adminRespondedAt ?? concern.updatedAt),
      href: "/dashboard/customer#concerns",
    });
  }

  notifications.sort(
    (left, right) =>
      new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime()
  );
  const recentNotifications = notifications.slice(0, 40);
  const readRecords = await NotificationRead.find({
    user: auth.userId,
    notificationId: { $in: recentNotifications.map((item) => item.id) },
  })
    .select("notificationId")
    .lean();
  const readIds = new Set(readRecords.map((record) => record.notificationId));

  return NextResponse.json({
    notifications: recentNotifications.map((notification) => ({
      ...notification,
      read: readIds.has(notification.id),
    })),
  });
}

export async function PATCH(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = markReadSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid notification ID." }, { status: 400 });
  }

  await connectDB();
  await NotificationRead.findOneAndUpdate(
    { user: auth.userId, notificationId: parsed.data.notificationId },
    { $set: { readAt: new Date() } },
    { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }
  );
  return NextResponse.json({ success: true });
}
