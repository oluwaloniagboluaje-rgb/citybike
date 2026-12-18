import Order from "@/models/order";
import { isReminderDue } from "@/libs/trackingReminderSchedule";

export const TERMINAL_ORDER_STATUSES = [
  "delivered",
  "delivery_confirmed",
  "delivered_by_courier",
  "cancelled",
];

export function getLastTrackingUpdate(order: {
  statusHistory?: { at?: Date | string; status?: string }[];
  dhlStatusHistory?: { at?: Date | string; status?: string }[];
  internationalStatusHistory?: { at?: Date | string; status?: string }[];
  createdAt: Date | string;
}) {
  const timestamps = [
    ...(order.statusHistory ?? []),
    ...(order.dhlStatusHistory ?? []),
    ...(order.internationalStatusHistory ?? []),
  ]
    .map((entry) => entry.at)
    .filter((at): at is Date | string => Boolean(at))
    .map((at) => new Date(at));
  return timestamps.length
    ? new Date(Math.max(...timestamps.map((date) => date.getTime())))
    : new Date(order.createdAt);
}

export function getLatestTrackingStatus(order: {
  status?: string;
  statusHistory?: { at?: Date | string; status?: string }[];
  dhlStatusHistory?: { at?: Date | string; status?: string }[];
  internationalStatusHistory?: { at?: Date | string; status?: string }[];
}) {
  const latest = [
    ...(order.statusHistory ?? []),
    ...(order.dhlStatusHistory ?? []),
    ...(order.internationalStatusHistory ?? []),
  ]
    .filter((entry) => entry.at && entry.status)
    .sort(
      (left, right) =>
        new Date(right.at!).getTime() - new Date(left.at!).getTime()
    )[0];
  return latest?.status ?? order.status ?? "pending";
}

export function hasTrackingReminderElapsed(start: Date, now: Date) {
  return isReminderDue(start, now);
}

export async function findActiveOrdersNeedingTrackingUpdate(now: Date) {
  const orders = await Order.find({
    status: { $nin: TERMINAL_ORDER_STATUSES },
  })
    .select("trackingNumber status statusHistory dhlStatusHistory internationalStatusHistory createdAt lastTrackingReminderAt lastTrackingReminderAttemptAt customer")
    .populate("customer", "name")
    .sort({ createdAt: 1 })
    .lean();

  return orders.filter((order) => {
    const latestDhlStatus = order.dhlStatusHistory?.at(-1)?.status;
    const terminalDhlStatus = ["delivered", "returned"].includes(latestDhlStatus ?? "");
    return !terminalDhlStatus &&
      hasTrackingReminderElapsed(getLastTrackingUpdate(order), now);
  });
}

export function getReminderDueFrom(order: {
  statusHistory?: { at?: Date | string; status?: string }[];
  dhlStatusHistory?: { at?: Date | string; status?: string }[];
  internationalStatusHistory?: { at?: Date | string; status?: string }[];
  createdAt: Date | string;
  lastTrackingReminderAt?: Date | string;
  lastTrackingReminderAttemptAt?: Date | string;
}) {
  const latestStatusUpdate = getLastTrackingUpdate(order);
  const lastReminder = order.lastTrackingReminderAt
    ? new Date(order.lastTrackingReminderAt)
    : new Date(0);
  const lastAttempt = order.lastTrackingReminderAttemptAt
    ? new Date(order.lastTrackingReminderAttemptAt)
    : new Date(0);
  return new Date(
    Math.max(
      latestStatusUpdate.getTime(),
      lastReminder.getTime(),
      lastAttempt.getTime()
    )
  );
}
