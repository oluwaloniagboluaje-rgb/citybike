import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import { sendMail } from "@/libs/mailer";
import { sendWhatsApp } from "@/libs/notify";
import Order from "@/models/order";
import User from "@/models/User";
import {
  findActiveOrdersNeedingTrackingUpdate,
  getLastTrackingUpdate,
  getLatestTrackingStatus,
  getReminderDueFrom,
  hasTrackingReminderElapsed,
  TERMINAL_ORDER_STATUSES,
} from "@/libs/trackingReminders";
import { isOperationalTime } from "@/libs/trackingReminderSchedule";

function htmlEscape(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendAdminEmail(to: string, subject: string, html: string) {
  const result = await sendMail({ to, subject, html });
  if (
    result &&
    typeof result === "object" &&
    "error" in result &&
    result.error
  ) {
    throw new Error(`Email provider rejected the reminder for ${to}.`);
  }
  if (
    result &&
    typeof result === "object" &&
    "rejected" in result &&
    Array.isArray(result.rejected) &&
    result.rejected.length > 0
  ) {
    throw new Error(`Email provider rejected the reminder for ${to}.`);
  }
}

async function notifyAdmins(
  admins: { email: string; phone: string }[],
  order: {
    trackingNumber: string;
    status: string;
    updatedAt: Date;
  },
  dashboardUrl: string
) {
  const failures: string[] = [];
  const subject = `Tracking update required for #${order.trackingNumber}`;
  const message =
    `Tracking update required for order #${order.trackingNumber}. ` +
    `Current status: ${order.status.replace(/_/g, " ")}. ` +
    `Last tracking update: ${order.updatedAt.toLocaleString("en-NG", {
      timeZone: "Africa/Lagos",
    })}. Review it in the admin dashboard: ${dashboardUrl}`;
  const html = `<div style="font-family:Arial,sans-serif;color:#1f2937"><h2>Tracking update required</h2><p>Order <strong>#${htmlEscape(order.trackingNumber)}</strong> has not had a tracking-status update for five operational hours.</p><p>Current status: ${htmlEscape(order.status.replace(/_/g, " "))}</p><p>Last update: ${htmlEscape(order.updatedAt.toLocaleString("en-NG", { timeZone: "Africa/Lagos" }))}</p><p><a href="${htmlEscape(dashboardUrl)}">Open the admin dashboard</a></p></div>`;

  for (const admin of admins) {
    try {
      await sendAdminEmail(admin.email, subject, html);
    } catch (error) {
      console.error(`Tracking reminder email failed for admin ${admin.email}:`, error);
      failures.push(`email:${admin.email}`);
    }

    if (!admin.phone) {
      failures.push(`whatsapp:${admin.email}:missing-phone`);
      continue;
    }
    const sent = await sendWhatsApp(admin.phone, message);
    if (!sent) failures.push(`whatsapp:${admin.email}`);
  }
  return failures;
}

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json(
      { error: "CRON_SECRET is not configured." },
      { status: 503 }
    );
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  if (!isOperationalTime(now)) {
    return NextResponse.json({ skipped: true, reason: "Outside operational hours." });
  }

  await connectDB();
  const [admins, activeOrders] = await Promise.all([
    User.find({ role: "admin", isActive: { $ne: false } }).select("email phone").lean(),
    findActiveOrdersNeedingTrackingUpdate(now),
  ]);
  if (admins.length === 0) {
    return NextResponse.json({ error: "No admin recipients were found." }, { status: 503 });
  }

  const dashboardUrl = new URL("/dashboard/admin", req.nextUrl.origin).toString();
  const claimExpiredBefore = new Date(now.getTime() - 20 * 60 * 1000);
  let sentCount = 0;
  let failedCount = 0;

  for (const candidate of activeOrders) {
    if (!hasTrackingReminderElapsed(getReminderDueFrom(candidate), now)) continue;
    const claimedAt = new Date();
    const claimed = await Order.findOneAndUpdate(
      {
        _id: candidate._id,
        status: { $nin: TERMINAL_ORDER_STATUSES },
        $or: [
          { trackingReminderClaimedAt: { $exists: false } },
          { trackingReminderClaimedAt: null },
          { trackingReminderClaimedAt: { $lt: claimExpiredBefore } },
        ],
      },
      { $set: { trackingReminderClaimedAt: claimedAt } },
      { returnDocument: "after" }
    );
    if (!claimed) continue;

    const latestUpdate = getLastTrackingUpdate(claimed);
    const dueFrom = getReminderDueFrom(claimed);
    if (!hasTrackingReminderElapsed(dueFrom, now)) {
      await Order.updateOne(
        { _id: claimed._id, trackingReminderClaimedAt: claimedAt },
        { $unset: { trackingReminderClaimedAt: 1 } }
      );
      continue;
    }

    const failures = await notifyAdmins(
      admins.map((admin) => ({
        email: admin.email,
        phone: admin.phone,
      })),
      {
        trackingNumber: claimed.trackingNumber,
        status: getLatestTrackingStatus(claimed),
        updatedAt: latestUpdate,
      },
      dashboardUrl
    );
    if (failures.length > 0) {
      failedCount++;
      await Order.updateOne(
        { _id: claimed._id, trackingReminderClaimedAt: claimedAt },
        {
          $set: { lastTrackingReminderAttemptAt: now },
          $unset: { trackingReminderClaimedAt: 1 },
        }
      );
      console.error(
        `Tracking reminder delivery incomplete for order ${claimed.trackingNumber}:`,
        failures
      );
      continue;
    }

    const saved = await Order.updateOne(
      { _id: claimed._id, trackingReminderClaimedAt: claimedAt },
      {
        $set: {
          lastTrackingReminderAt: now,
          lastTrackingReminderAttemptAt: now,
        },
        $unset: { trackingReminderClaimedAt: 1 },
      }
    );
    if (saved.modifiedCount === 1) sentCount++;
    else {
      failedCount++;
      console.error(`Could not persist reminder timestamp for order ${claimed.trackingNumber}.`);
    }
  }

  return NextResponse.json({ sentCount, failedCount });
}
