import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import MarketingCampaign from "@/models/marketingCampaign";
import {
  authorizeMarketingAdmin,
  marketingAuthError,
} from "@/libs/marketingAdmin";
import {
  assertMarketingQueueConfigured,
  publishMarketingDispatch,
} from "@/libs/marketingQueue";
import { getMarketingCampaignDeliveryProvider } from "@/libs/resendMarketing";
import MarketingCampaignRecipient from "@/models/marketingCampaignRecipient";

const sendSchema = z.object({
  scheduledAt: z.string().datetime().optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: RouteContext) {
  try {
    const auth = await authorizeMarketingAdmin(request);
    if (!auth.ok) return marketingAuthError(auth);
    const { id } = await params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    }

    const body = await request.json().catch(() => ({}));
    const parsed = sendSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid schedule time." },
        { status: 400 }
      );
    }
    await connectDB();
    const campaignToSend = await MarketingCampaign.findById(id).lean();
    if (!campaignToSend) {
      return NextResponse.json({ error: "Campaign not found." }, { status: 404 });
    }
    if (
      campaignToSend.audienceType === "selected_customers" &&
      campaignToSend.customerIds.length === 0
    ) {
      return NextResponse.json(
        { error: "Select at least one customer before sending." },
        { status: 400 }
      );
    }
    if (
      campaignToSend.audienceType === "locations" &&
      campaignToSend.countries.length === 0 &&
      campaignToSend.cities.length === 0
    ) {
      return NextResponse.json(
        { error: "Choose at least one customer location before sending." },
        { status: 400 }
      );
    }

    if (campaignToSend.providerBroadcastId) {
      return NextResponse.json(
        { error: "This campaign already has a Resend Broadcast. It cannot be sent again." },
        { status: 409 }
      );
    }

    const recipientProgress = await MarketingCampaignRecipient.exists({
      campaign: id,
      $or: [{ attempts: { $gt: 0 } }, { status: { $ne: "pending" } }],
    });
    if (
      campaignToSend.sentCount > 0 ||
      campaignToSend.batchNumber > 0 ||
      recipientProgress
    ) {
      return NextResponse.json(
        {
          error:
            "This campaign has existing delivery progress. Reconcile its previous delivery before starting it again.",
        },
        { status: 409 }
      );
    }

    const requestedDate = parsed.data.scheduledAt
      ? new Date(parsed.data.scheduledAt)
      : new Date();
    const isScheduled = requestedDate.getTime() > Date.now();
    const scheduledAt = isScheduled ? requestedDate : new Date();
    if (
      isScheduled &&
      requestedDate.getTime() > Date.now() + 365 * 24 * 60 * 60 * 1000
    ) {
      return NextResponse.json(
        { error: "Campaigns cannot be scheduled more than one year ahead." },
        { status: 400 }
      );
    }

    let deliveryProvider: "resend_broadcast" | "resend_batch_legacy";
    try {
      assertMarketingQueueConfigured();
      deliveryProvider = getMarketingCampaignDeliveryProvider();
    } catch (error) {
      return NextResponse.json(
        {
          error:
            error instanceof Error
              ? error.message
              : "Campaign delivery queue is not configured.",
        },
        { status: 503 }
      );
    }
    const analyticsNotice =
      deliveryProvider === "resend_batch_legacy"
        ? " Delivery and engagement event tracking will be limited until a Resend webhook is configured."
        : "";

    const campaign = await MarketingCampaign.findOneAndUpdate(
      { _id: id, status: { $in: ["draft", "scheduled"] } },
      {
        $set: {
          status: "scheduled",
          deliveryProvider,
          scheduledAt,
          lastError: "",
          recipientCount: 0,
          sentCount: 0,
          deliveredCount: 0,
          bouncedCount: 0,
          failedCount: 0,
          skippedCount: 0,
          openedCount: 0,
          clickedCount: 0,
          batchNumber: 0,
        },
        $unset: {
          providerBroadcastId: 1,
          resendSegmentId: 1,
          resendContactImportId: 1,
        },
      },
      { returnDocument: "after" }
    );
    if (!campaign) {
      return NextResponse.json(
        { error: "Only draft or scheduled campaigns can be sent." },
        { status: 409 }
      );
    }

    await MarketingCampaignRecipient.deleteMany({
      campaign: campaign._id,
      status: "pending",
      attempts: 0,
    });

    if (isScheduled) {
      try {
        await publishMarketingDispatch({
          dispatch: {
            campaignId: id,
            scheduledAt: scheduledAt.getTime(),
            batchNumber: 0,
          },
          notBefore: scheduledAt,
        });
      } catch (error) {
        await MarketingCampaign.updateOne(
          {
            _id: id,
            status: "scheduled",
            scheduledAt,
          },
          {
            $set: {
              lastError:
                `QStash enqueue failed: ${
                  error instanceof Error
                    ? error.message
                    : "Could not queue campaign scheduling."
                }`,
            },
          }
        );
        throw error;
      }

      return NextResponse.json({
        campaign,
        message: `Campaign scheduled successfully.${analyticsNotice}`,
      });
    }

    try {
      await publishMarketingDispatch({
        dispatch: {
          campaignId: id,
          scheduledAt: scheduledAt.getTime(),
          batchNumber: 0,
        },
      });
    } catch (error) {
      await MarketingCampaign.updateOne(
        {
          _id: id,
          status: "scheduled",
          scheduledAt,
        },
        {
          $set: {
            lastError:
              `QStash enqueue failed: ${
                error instanceof Error
                  ? error.message
                  : "Could not queue campaign delivery."
              }`,
          },
        }
      );
      throw error;
    }

    return NextResponse.json({
      campaign,
      message: `Campaign queued for immediate delivery.${analyticsNotice}`,
    });
  } catch (error) {
    console.error("Marketing campaign send failed:", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not start campaign delivery.",
      },
      { status: 502 }
    );
  }
}
