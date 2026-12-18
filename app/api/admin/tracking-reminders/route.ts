import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import {
  findActiveOrdersNeedingTrackingUpdate,
  getLastTrackingUpdate,
  getLatestTrackingStatus,
} from "@/libs/trackingReminders";
import { isOperationalTime } from "@/libs/trackingReminderSchedule";

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const now = new Date();
  if (!isOperationalTime(now)) {
    return NextResponse.json({ orders: [] });
  }
  const orders = await findActiveOrdersNeedingTrackingUpdate(now);
  return NextResponse.json({
    orders: orders.map((order) => ({
      _id: order._id,
      trackingNumber: order.trackingNumber,
      status: getLatestTrackingStatus(order),
      lastUpdatedAt: getLastTrackingUpdate(order),
      lastTrackingReminderAt: order.lastTrackingReminderAt ?? null,
      customerName:
        order.customer && typeof order.customer === "object" && "name" in order.customer
          ? order.customer.name
          : "Customer",
    })),
  });
}
