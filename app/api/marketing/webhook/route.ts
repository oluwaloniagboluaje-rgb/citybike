import { NextRequest, NextResponse } from "next/server";
import { Types } from "mongoose";
import { Resend } from "resend";
import { connectDB } from "@/libs/mongodb";
import MarketingCampaign from "@/models/marketingCampaign";
import MarketingCampaignRecipient from "@/models/marketingCampaignRecipient";
import User from "@/models/User";

const EMAIL_EVENT_TYPES = new Set([
  "email.delivered",
  "email.bounced",
  "email.failed",
  "email.opened",
  "email.clicked",
  "email.suppressed",
]);

export async function POST(request: NextRequest) {
  const apiKey = process.env.RESEND_API_KEY;
  const webhookSecret = process.env.RESEND_WEBHOOK_SECRET;
  if (!apiKey || !webhookSecret) {
    return NextResponse.json(
      { error: "Email provider webhook is not configured." },
      { status: 503 }
    );
  }

  let event;
  try {
    const payload = await request.text();
    const resend = new Resend(apiKey);
    event = resend.webhooks.verify({
      payload,
      webhookSecret,
      headers: {
        id: request.headers.get("svix-id") || "",
        timestamp: request.headers.get("svix-timestamp") || "",
        signature: request.headers.get("svix-signature") || "",
      },
    });
  } catch (error) {
    console.error("Marketing provider webhook signature verification failed:", error);
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  if (event.type === "contact.updated") {
    if (event.data.unsubscribed) {
      await connectDB();
      await User.updateOne(
        { email: event.data.email.toLowerCase(), role: "customer" },
        {
          $set: {
            marketingConsent: false,
            marketingUnsubscribedAt: new Date(event.created_at),
          },
        }
      );
    }
    return NextResponse.json({ received: true });
  }
  if (!EMAIL_EVENT_TYPES.has(event.type)) {
    return NextResponse.json({ received: true });
  }

  await connectDB();
  const recipientIds = new Set<string>();
  const emailId =
    "email_id" in event.data && typeof event.data.email_id === "string"
      ? event.data.email_id
      : null;
  const tags = "tags" in event.data ? event.data.tags : undefined;
  if (emailId) {
    const recipient = await MarketingCampaignRecipient.findOne({
      providerEmailId: emailId,
    }).select("_id");
    if (recipient) recipientIds.add(recipient._id.toString());
  }
  const recipientTag = tags?.recipient_id;
  const campaignTag = tags?.campaign_id;
  if (
    recipientTag &&
    campaignTag &&
    Types.ObjectId.isValid(recipientTag) &&
    Types.ObjectId.isValid(campaignTag)
  ) {
    const recipient = await MarketingCampaignRecipient.findOne({
      _id: new Types.ObjectId(recipientTag),
      campaign: new Types.ObjectId(campaignTag),
    }).select("_id");
    if (recipient) recipientIds.add(recipient._id.toString());
  }
  const broadcastId =
    "broadcast_id" in event.data &&
    typeof event.data.broadcast_id === "string"
      ? event.data.broadcast_id
      : null;
  const recipients =
    "to" in event.data && Array.isArray(event.data.to) ? event.data.to : [];
  if (broadcastId && recipients.length) {
    const campaign = await MarketingCampaign.findOne({
      providerBroadcastId: broadcastId,
    }).select("_id");
    if (campaign) {
      const broadcastRecipients = await MarketingCampaignRecipient.find({
        campaign: campaign._id,
        status: { $in: ["processing", "sent", "delivered", "bounced", "failed"] },
        email: {
          $in: recipients
            .filter((email): email is string => typeof email === "string")
            .map((email) => email.toLowerCase()),
        },
      }).select("_id");
      for (const recipient of broadcastRecipients) {
        recipientIds.add(recipient._id.toString());
      }
    }
  }
  if (!recipientIds.size) {
    return NextResponse.json({ received: true });
  }

  const incrementByCampaign = new Map<string, Record<string, number>>();
  const campaignIds = new Set<string>();
  for (const id of recipientIds) {
    const recipient = await MarketingCampaignRecipient.findById(id)
      .select("_id campaign deliveredAt bouncedAt failedAt openedAt clickedAt status")
      .lean();
    if (!recipient) continue;

    let update: Record<string, unknown> | null = null;
    let incrementKey: string | null = null;
    let updateFilter: Record<string, unknown> = { _id: recipient._id };
    if (
      event.type === "email.delivered" &&
      !recipient.deliveredAt &&
      !recipient.bouncedAt &&
      !recipient.failedAt
    ) {
      update = { status: "delivered", deliveredAt: new Date(event.created_at) };
      incrementKey = "deliveredCount";
      updateFilter = {
        ...updateFilter,
        status: { $in: ["processing", "sent"] },
        deliveredAt: { $exists: false },
        bouncedAt: { $exists: false },
        failedAt: { $exists: false },
      };
    } else if (
      event.type === "email.bounced" &&
      !recipient.deliveredAt &&
      !recipient.bouncedAt &&
      !recipient.failedAt
    ) {
      update = { status: "bounced", bouncedAt: new Date(event.created_at) };
      incrementKey = "bouncedCount";
      updateFilter = {
        ...updateFilter,
        status: { $in: ["processing", "sent"] },
        deliveredAt: { $exists: false },
        bouncedAt: { $exists: false },
        failedAt: { $exists: false },
      };
    } else if (
      event.type === "email.failed" &&
      !recipient.deliveredAt &&
      !recipient.bouncedAt &&
      !recipient.failedAt
    ) {
      update = {
        status: "failed",
        failedAt: new Date(event.created_at),
        lastError: event.data.failed.reason,
      };
      incrementKey = "failedCount";
      updateFilter = {
        ...updateFilter,
        status: { $in: ["processing", "sent"] },
        deliveredAt: { $exists: false },
        bouncedAt: { $exists: false },
        failedAt: { $exists: false },
      };
    } else if (
      event.type === "email.suppressed" &&
      ["pending", "processing", "sent"].includes(recipient.status) &&
      !recipient.deliveredAt &&
      !recipient.bouncedAt &&
      !recipient.failedAt
    ) {
      update = {
        status: "skipped",
        lastError: "Resend suppressed this contact.",
      };
      incrementKey = "skippedCount";
      updateFilter = {
        ...updateFilter,
        status: { $in: ["pending", "processing", "sent"] },
        deliveredAt: { $exists: false },
        bouncedAt: { $exists: false },
        failedAt: { $exists: false },
      };
    } else if (event.type === "email.opened" && !recipient.openedAt) {
      update = { openedAt: new Date(event.created_at) };
      incrementKey = "openedCount";
      updateFilter.status = {
        $in: ["sent", "delivered", "bounced", "failed"],
      };
      updateFilter.openedAt = { $exists: false };
    } else if (event.type === "email.clicked" && !recipient.clickedAt) {
      update = { clickedAt: new Date(event.created_at) };
      incrementKey = "clickedCount";
      updateFilter.status = {
        $in: ["sent", "delivered", "bounced", "failed"],
      };
      updateFilter.clickedAt = { $exists: false };
    }
    if (!update || !incrementKey) continue;

    const result = await MarketingCampaignRecipient.updateOne(
      updateFilter,
      { $set: update }
    );
    if (!result.modifiedCount) continue;
    const campaignId = recipient.campaign.toString();
    campaignIds.add(campaignId);
    const increments = incrementByCampaign.get(campaignId) || {};
    increments[incrementKey] = (increments[incrementKey] || 0) + 1;
    incrementByCampaign.set(campaignId, increments);
  }

  for (const campaignId of campaignIds) {
    await MarketingCampaign.updateOne(
      { _id: campaignId },
      { $inc: incrementByCampaign.get(campaignId) }
    );
  }
  return NextResponse.json({ received: true });
}
