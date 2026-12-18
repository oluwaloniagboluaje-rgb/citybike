import MarketingCampaign from "@/models/marketingCampaign";
import MarketingCampaignRecipient from "@/models/marketingCampaignRecipient";
import { connectDB } from "@/libs/mongodb";
import User from "@/models/User";
import { createUnsubscribeToken } from "@/libs/marketingConsent";
import {
  findEligibleCustomerPage,
  type MarketingAudience,
} from "@/libs/marketingRecipients";
import {
  getCampaignPlainText,
  marketingAppUrl,
  renderMarketingEmail,
  RESEND_UNSUBSCRIBE_PLACEHOLDER,
} from "@/libs/marketingEmail";
import { publishMarketingDispatch } from "@/libs/marketingQueue";
import {
  getMarketingResendClient,
} from "@/libs/resendMarketing";

const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL;
const BATCH_SIZE = 100;
const MAX_ATTEMPTS = 5;
const WORKER_LOCK_MS = 5 * 60 * 1000;

export interface CampaignEmailContent {
  name: string;
  subject: string;
  message: string;
  imageUrl?: string;
  imageLink?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  discountCode?: string;
}

function buildMessage(
  content: CampaignEmailContent,
  unsubscribeUrl: string
) {
  const html = renderMarketingEmail(content, unsubscribeUrl);
  const text = getCampaignPlainText(content, unsubscribeUrl);
  return { html, text };
}

export async function sendMarketingTestEmail(
  content: CampaignEmailContent,
  recipient: string
): Promise<void> {
  const resend = getMarketingResendClient();
  const { html, text } = buildMessage(content, "#unsubscribe");
  const response = await resend.emails.send({
    from: `CityBike Logistics <${RESEND_FROM_EMAIL}>`,
    to: recipient,
    subject: `[TEST] ${content.subject}`,
    html,
    text,
    tags: [{ name: "campaign_test", value: "true" }],
  });
  if (response.error) {
    throw new Error(response.error.message);
  }
}

async function prepareCampaign(campaignId: string): Promise<boolean> {
  const now = new Date();
  const campaign = await MarketingCampaign.findOneAndUpdate(
    {
      _id: campaignId,
      status: { $in: ["scheduled", "preparing"] },
      scheduledAt: { $lte: now },
      $or: [
        { workerLockedUntil: { $exists: false } },
        { workerLockedUntil: null },
        { workerLockedUntil: { $lt: now } },
      ],
    },
    {
      $set: {
        status: "preparing",
        workerLockedUntil: new Date(now.getTime() + WORKER_LOCK_MS),
      },
    },
    { returnDocument: "after" }
  );
  if (!campaign) return false;

  try {
    const audience: MarketingAudience = {
      type: campaign.audienceType,
      customerIds: campaign.customerIds.map(String),
      countries: campaign.countries,
      cities: campaign.cities,
    };
    let afterId = "";
    while (true) {
      const { customers } = await findEligibleCustomerPage({
        page: 1,
        pageSize: 500,
        previousCustomersOnly: audience.type === "previous_customers",
        search: "",
        afterId,
        audience,
      });
      if (!customers.length) break;

      await MarketingCampaignRecipient.bulkWrite(
        customers.map((recipient) => ({
          updateOne: {
            filter: { campaign: campaign._id, user: recipient._id },
            update: {
              $setOnInsert: {
                campaign: campaign._id,
                user: recipient._id,
                email: recipient.email,
                name: recipient.name,
                status: "pending",
                attempts: 0,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false }
      );
      afterId = customers[customers.length - 1]._id.toString();
    }
    const recipientCount = await MarketingCampaignRecipient.countDocuments({
      campaign: campaign._id,
    });

    if (!recipientCount) {
      await MarketingCampaign.updateOne(
        { _id: campaign._id, status: "preparing" },
        {
          $set: {
            status: "failed",
            recipientCount: 0,
            lastError: "No active, subscribed customer accounts were found.",
          },
          $unset: { workerLockedUntil: 1 },
        }
      );
      return false;
    }

    await MarketingCampaign.updateOne(
      { _id: campaign._id, status: "preparing" },
      {
        $set: {
          status: "queued",
          recipientCount,
          lastError: "",
        },
        $unset: { workerLockedUntil: 1 },
      }
    );
    return true;
  } catch (error) {
    await MarketingCampaign.updateOne(
      { _id: campaign._id, status: "preparing" },
      {
        $set: {
          status: "scheduled",
          lastError:
            error instanceof Error ? error.message : "Could not prepare campaign recipients.",
        },
        $unset: { workerLockedUntil: 1 },
      }
    );
    throw error;
  }
}

function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""').replace(/\r?\n/g, " ")}"`;
}

async function findCampaignSegment(
  name: string
): Promise<{ id: string } | null> {
  const resend = getMarketingResendClient();
  let after: string | undefined;
  do {
    const response = await resend.segments.list({
      limit: 100,
      ...(after ? { after } : {}),
    });
    if (response.error) {
      throw new Error(`Could not list Resend segments: ${response.error.message}`);
    }
    const segments = response.data.data;
    const match = segments.find((segment) => segment.name === name);
    if (match) return { id: match.id };
    after = response.data.has_more
      ? segments[segments.length - 1]?.id
      : undefined;
  } while (after);
  return null;
}

async function ensureCampaignSegment(campaignId: string): Promise<string> {
  const campaign = await MarketingCampaign.findById(campaignId)
    .select("resendSegmentId")
    .lean();
  if (!campaign) throw new Error("Campaign not found.");
  if (campaign.resendSegmentId) return campaign.resendSegmentId;

  const name = `CityBike campaign ${campaignId}`;
  const existing = await findCampaignSegment(name);
  if (existing) {
    await MarketingCampaign.updateOne(
      { _id: campaignId, resendSegmentId: { $exists: false } },
      { $set: { resendSegmentId: existing.id } }
    );
    return existing.id;
  }

  const response = await getMarketingResendClient().segments.create({ name });
  if (response.error) {
    throw new Error(`Could not create Resend campaign segment: ${response.error.message}`);
  }
  await MarketingCampaign.updateOne(
    { _id: campaignId, resendSegmentId: { $exists: false } },
    { $set: { resendSegmentId: response.data.id } }
  );
  return response.data.id;
}

async function findCampaignBroadcast(
  name: string,
  segmentId: string
): Promise<string | null> {
  const resend = getMarketingResendClient();
  let after: string | undefined;
  do {
    const response = await resend.broadcasts.list({
      limit: 100,
      ...(after ? { after } : {}),
    });
    if (response.error) {
      throw new Error(`Could not list Resend broadcasts: ${response.error.message}`);
    }
    const match = response.data.data.find(
      (broadcast) =>
        broadcast.name === name &&
        (broadcast.segment_id || broadcast.audience_id) === segmentId
    );
    if (match) return match.id;
    const broadcasts = response.data.data;
    after = response.data.has_more
      ? broadcasts[broadcasts.length - 1]?.id
      : undefined;
  } while (after);
  return null;
}

async function createCampaignContactImport(
  campaignId: string,
  segmentId: string
): Promise<string> {
  const recipientRows = await MarketingCampaignRecipient.find({
    campaign: campaignId,
    status: "pending",
  })
    .select("_id user email name")
    .sort({ _id: 1 })
    .lean();
  const users = await User.find({
    _id: { $in: recipientRows.map((recipient) => recipient.user) },
    role: "customer",
    isActive: { $ne: false },
    marketingConsent: true,
    $or: [
      { marketingUnsubscribedAt: { $exists: false } },
      { marketingUnsubscribedAt: null },
    ],
  })
    .select("_id email name")
    .lean();
  const eligibleById = new Map(
    users.map((user) => [user._id.toString(), user])
  );
  const consentedRows = recipientRows.filter((recipient) =>
    eligibleById.has(recipient.user.toString())
  );
  const skippedRows = recipientRows.filter(
    (recipient) => !eligibleById.has(recipient.user.toString())
  );
  const seenEmails = new Set<string>();
  const duplicateRows: typeof recipientRows = [];
  const eligibleRows = consentedRows.filter((recipient) => {
    const user = eligibleById.get(recipient.user.toString());
    const email = user?.email.toLowerCase();
    if (!email || seenEmails.has(email)) {
      duplicateRows.push(recipient);
      return false;
    }
    seenEmails.add(email);
    return true;
  });
  const rowsToSkip = [...skippedRows, ...duplicateRows];

  if (rowsToSkip.length) {
    await MarketingCampaignRecipient.updateMany(
      {
        _id: { $in: rowsToSkip.map((recipient) => recipient._id) },
        status: "pending",
      },
      {
        $set: {
          status: "skipped",
          lastError: "Customer is ineligible or duplicated in this campaign.",
        },
      }
    );
    await MarketingCampaign.updateOne(
      { _id: campaignId },
      { $inc: { skippedCount: rowsToSkip.length } }
    );
  }

  if (!eligibleRows.length) return "";

  await MarketingCampaignRecipient.bulkWrite(
    eligibleRows.map((recipient) => {
      const currentUser = eligibleById.get(recipient.user.toString());
      return {
        updateOne: {
          filter: { _id: recipient._id, status: "pending" },
          update: {
            $set: {
              email: currentUser!.email,
              name: currentUser!.name,
            },
          },
        },
      };
    }),
    { ordered: false }
  );

  const csv = [
    "email,first_name",
    ...eligibleRows.map((recipient) => {
      const currentUser = eligibleById.get(recipient.user.toString())!;
      return `${csvCell(currentUser.email)},${csvCell(currentUser.name)}`;
    }),
  ].join("\n");
  const response = await getMarketingResendClient().contacts.imports.create({
    file: new Blob([csv], { type: "text/csv" }),
    columnMap: { email: "email", firstName: "first_name" },
    onConflict: "upsert",
    segments: [{ id: segmentId }],
  });
  if (response.error) {
    throw new Error(`Could not sync campaign contacts to Resend: ${response.error.message}`);
  }
  await MarketingCampaign.updateOne(
    { _id: campaignId },
    {
      $set: {
        resendContactImportId: response.data.id,
        recipientCount: eligibleRows.length + rowsToSkip.length,
      },
    }
  );
  return response.data.id;
}

async function removeIneligibleSegmentContacts(
  campaignId: string,
  segmentId: string
): Promise<void> {
  const rows = await MarketingCampaignRecipient.find({
    campaign: campaignId,
    status: "pending",
  })
    .select("_id user email")
    .lean();
  const users = await User.find({
    _id: { $in: rows.map((recipient) => recipient.user) },
    role: "customer",
    isActive: { $ne: false },
    marketingConsent: true,
    $or: [
      { marketingUnsubscribedAt: { $exists: false } },
      { marketingUnsubscribedAt: null },
    ],
  })
    .select("_id")
    .lean();
  const eligibleIds = new Set(users.map((user) => user._id.toString()));
  const ineligible = rows.filter(
    (recipient) => !eligibleIds.has(recipient.user.toString())
  );
  if (!ineligible.length) return;

  const resend = getMarketingResendClient();
  for (const recipient of ineligible) {
    const response = await resend.contacts.segments.remove({
      email: recipient.email,
      segmentId,
    });
    if (response.error) {
      throw new Error(
        `Could not remove a withdrawn contact from the campaign segment: ${response.error.message}`
      );
    }
  }
  await MarketingCampaignRecipient.updateMany(
    {
      _id: { $in: ineligible.map((recipient) => recipient._id) },
      status: "pending",
    },
    {
      $set: {
        status: "skipped",
        lastError: "Customer withdrew marketing consent before delivery.",
      },
    }
  );
  await MarketingCampaign.updateOne(
    { _id: campaignId },
    { $inc: { skippedCount: ineligible.length } }
  );
}

async function markCampaignFailed(
  campaignId: string,
  message: string,
  segmentId?: string
): Promise<void> {
  if (segmentId) {
    const removed = await getMarketingResendClient().segments.remove(segmentId);
    if (removed.error) {
      throw new Error(`Could not clean up failed campaign segment: ${removed.error.message}`);
    }
  }
  await MarketingCampaign.updateOne(
    { _id: campaignId },
    {
      $set: { status: "failed", lastError: message },
      $unset: { workerLockedUntil: 1 },
    }
  );
}

async function completeCampaignBroadcast(
  campaignId: string,
  broadcastId: string
): Promise<void> {
  const campaign = await MarketingCampaign.findById(campaignId)
    .select("resendSegmentId sentCount failedCount")
    .lean();
  if (!campaign) return;
  if (campaign.resendSegmentId) {
    const removed = await getMarketingResendClient().segments.remove(
      campaign.resendSegmentId
    );
    if (removed.error && removed.error.statusCode !== 404) {
      throw new Error(`Could not remove completed campaign segment: ${removed.error.message}`);
    }
  }
  const latest = await MarketingCampaign.findById(campaignId)
    .select("sentCount failedCount")
    .lean();
  const failedCount = latest?.failedCount || 0;
  await MarketingCampaign.updateOne(
    { _id: campaignId, providerBroadcastId: broadcastId },
    {
      $set: {
        status:
          failedCount > 0
            ? latest?.sentCount
              ? "partial"
              : "failed"
            : "sent",
        sentAt: new Date(),
        lastError: "",
      },
      $unset: { workerLockedUntil: 1 },
    }
  );
}

async function recordBroadcastQueued(
  campaignId: string,
  recipientCount: number
): Promise<void> {
  await MarketingCampaignRecipient.updateMany(
    { campaign: campaignId, status: "processing" },
    { $set: { status: "sent", sentAt: new Date(), lastError: "" } }
  );
  await MarketingCampaign.updateOne(
    { _id: campaignId },
    {
      $set: {
        status: "sending",
        sentCount: recipientCount,
        lastError: "",
      },
      $unset: { workerLockedUntil: 1 },
    }
  );
}

export async function processCampaignBroadcast(
  campaignId: string
): Promise<{ processed: number; status: string; error?: string }> {
  await connectDB();
  let campaign = await MarketingCampaign.findById(campaignId);
  if (!campaign) return { processed: 0, status: "not_found" };

  if (
    ["scheduled", "preparing"].includes(campaign.status) &&
    campaign.scheduledAt &&
    campaign.scheduledAt <= new Date()
  ) {
    const prepared = await prepareCampaign(campaignId);
    campaign = await MarketingCampaign.findById(campaignId);
    if (!campaign || !prepared) {
      return { processed: 0, status: campaign?.status || "not_found" };
    }
  }

  if (!["queued", "sending"].includes(campaign.status)) {
    return { processed: 0, status: campaign.status };
  }

  const now = new Date();
  campaign = await MarketingCampaign.findOneAndUpdate(
    {
      _id: campaignId,
      status: { $in: ["queued", "sending"] },
      $or: [
        { workerLockedUntil: { $exists: false } },
        { workerLockedUntil: null },
        { workerLockedUntil: { $lt: now } },
      ],
    },
    { $set: { workerLockedUntil: new Date(now.getTime() + WORKER_LOCK_MS) } },
    { returnDocument: "after" }
  );
  if (!campaign) {
    const current = await MarketingCampaign.findById(campaignId)
      .select("status")
      .lean();
    return { processed: 0, status: current?.status || "not_found" };
  }

  try {
    const resend = getMarketingResendClient();
    const segmentId =
      campaign.resendSegmentId ||
      (await ensureCampaignSegment(campaignId));
    const refreshedCampaign = await MarketingCampaign.findById(campaignId).lean();
    if (!refreshedCampaign) return { processed: 0, status: "not_found" };

    let importId = refreshedCampaign.resendContactImportId;
    if (!importId) {
      importId = await createCampaignContactImport(campaignId, segmentId);
      if (!importId) {
        await markCampaignFailed(
          campaignId,
          "No customers with explicit, active marketing consent were found.",
          segmentId
        );
        return { processed: 0, status: "failed" };
      }
    }

    if (!refreshedCampaign.providerBroadcastId) {
      const importResult = await resend.contacts.imports.get(importId);
      if (importResult.error) {
        throw new Error(
          `Could not check Resend contact import: ${importResult.error.message}`
        );
      }
      if (
        importResult.data.status === "queued" ||
        importResult.data.status === "in_progress"
      ) {
        await MarketingCampaign.updateOne(
          { _id: campaignId },
          { $unset: { workerLockedUntil: 1 } }
        );
        return { processed: 0, status: "queued" };
      }
      if (
        importResult.data.status === "failed" ||
        importResult.data.counts.failed > 0 ||
        importResult.data.counts.total === 0
      ) {
        const errorMessage =
          importResult.data.counts.failed > 0
            ? `Resend could not import ${importResult.data.counts.failed} campaign contact(s). No Broadcast was sent.`
            : "Resend contact synchronization failed. No Broadcast was sent.";
        await markCampaignFailed(campaignId, errorMessage, segmentId);
        return { processed: 0, status: "failed", error: errorMessage };
      }

      await removeIneligibleSegmentContacts(campaignId, segmentId);
      const remainingRecipients =
        await MarketingCampaignRecipient.countDocuments({
          campaign: campaignId,
          status: "pending",
        });
      if (!remainingRecipients) {
        await markCampaignFailed(
          campaignId,
          "No customers with active marketing consent remain.",
          segmentId
        );
        return { processed: 0, status: "failed" };
      }

      const name = `CityBike campaign ${campaignId}`;
      let broadcastId = await findCampaignBroadcast(name, segmentId);
      if (!broadcastId) {
        const { html, text } = buildMessage(
          campaign,
          RESEND_UNSUBSCRIBE_PLACEHOLDER
        );
        const created = await resend.broadcasts.create({
          name,
          segmentId,
          from: `CityBike Logistics <${RESEND_FROM_EMAIL}>`,
          subject: campaign.subject,
          html,
          text,
        });
        if (created.error) {
          throw new Error(`Could not create Resend Broadcast: ${created.error.message}`);
        }
        broadcastId = created.data.id;
      }
      await MarketingCampaign.updateOne(
        { _id: campaignId },
        {
          $set: {
            providerBroadcastId: broadcastId,
            status: "sending",
          },
        }
      );
    }

    const currentCampaign = await MarketingCampaign.findById(campaignId).lean();
    if (!currentCampaign?.providerBroadcastId) {
      throw new Error("Resend Broadcast ID was not saved.");
    }

    await MarketingCampaignRecipient.updateMany(
      { campaign: campaignId, status: "pending" },
      { $set: { status: "processing" }, $inc: { attempts: 1 } }
    );
    const broadcastResult = await resend.broadcasts.get(
      currentCampaign.providerBroadcastId
    );
    if (broadcastResult.error) {
      throw new Error(`Could not check Resend Broadcast: ${broadcastResult.error.message}`);
    }

    let broadcastStatus: string = broadcastResult.data.status;
    if (broadcastStatus === "draft") {
      const sent = await resend.broadcasts.send(
        currentCampaign.providerBroadcastId
      );
      if (sent.error) {
        const afterError = await resend.broadcasts.get(
          currentCampaign.providerBroadcastId
        );
        if (afterError.error) {
          throw new Error(
            `Resend send status is uncertain: ${afterError.error.message}`
          );
        }
        broadcastStatus = afterError.data.status;
        if (broadcastStatus === "draft") {
          throw new Error(`Could not send Resend Broadcast: ${sent.error.message}`);
        }
      } else {
        const sendStatus = await resend.broadcasts.get(
        currentCampaign.providerBroadcastId
        );
        if (sendStatus.error) {
        throw new Error(
          `Resend send status is uncertain: ${sendStatus.error.message}`
        );
        }
        broadcastStatus = sendStatus.data.status;
      }
    }

    if (broadcastStatus !== "queued" && broadcastStatus !== "sent") {
      throw new Error(
        `Resend Broadcast has unexpected status "${broadcastStatus}"; delivery was not marked as sent.`
      );
    }

    const acceptedCount = await MarketingCampaignRecipient.countDocuments({
      campaign: campaignId,
      status: { $in: ["processing", "sent", "delivered", "bounced", "failed"] },
    });
    await recordBroadcastQueued(campaignId, acceptedCount);

    if (broadcastStatus === "sent") {
      await completeCampaignBroadcast(
        campaignId,
        currentCampaign.providerBroadcastId
      );
      return { processed: acceptedCount, status: "sent" };
    }
    return { processed: acceptedCount, status: "sending" };
  } catch (error) {
    await MarketingCampaign.updateOne(
      { _id: campaignId },
      {
        $set: {
          lastError:
            error instanceof Error
              ? error.message
              : "Could not process campaign Broadcast.",
        },
        $unset: { workerLockedUntil: 1 },
      }
    );
    throw error;
  }
}

export async function processCampaignBatch(
  campaignId: string,
  expectedBatchNumber?: number
): Promise<{ processed: number; status: string; error?: string }> {
  await connectDB();
  const id = campaignId;
  let campaign = await MarketingCampaign.findById(id);
  if (
    campaign &&
    ["scheduled", "preparing"].includes(campaign.status) &&
    campaign.scheduledAt &&
    campaign.scheduledAt <= new Date()
  ) {
    await prepareCampaign(id);
  }

  const now = new Date();
  campaign = await MarketingCampaign.findOneAndUpdate(
    {
      _id: id,
      status: { $in: ["queued", "sending"] },
      ...(expectedBatchNumber === undefined
        ? {}
        : { batchNumber: expectedBatchNumber }),
      $or: [
        { workerLockedUntil: { $exists: false } },
        { workerLockedUntil: null },
        { workerLockedUntil: { $lt: now } },
      ],
    },
    {
      $set: {
        status: "sending",
        workerLockedUntil: new Date(now.getTime() + WORKER_LOCK_MS),
      },
    },
    { returnDocument: "after" }
  );
  if (!campaign) {
    const current = await MarketingCampaign.findById(id).select("status").lean();
    return { processed: 0, status: current?.status || "not_found" };
  }

  const pending = await MarketingCampaignRecipient.find({
    campaign: campaign._id,
    $or: [
      { status: "pending" },
      {
        status: "processing",
        updatedAt: { $lt: new Date(Date.now() - WORKER_LOCK_MS) },
      },
    ],
  })
    .sort({ _id: 1 })
    .limit(BATCH_SIZE)
    .lean();

  if (!pending.length) {
    const remaining = await MarketingCampaignRecipient.countDocuments({
      campaign: campaign._id,
      status: { $in: ["pending", "processing"] },
    });
    const failed = await MarketingCampaignRecipient.countDocuments({
      campaign: campaign._id,
      status: "failed",
    });
    const sentAt = remaining === 0 ? new Date() : undefined;
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      {
        $set: {
              status:
                remaining > 0
                  ? "queued"
                  : failed > 0
                    ? failed === campaign.recipientCount
                      ? "failed"
                      : "partial"
                    : campaign.sentCount > 0
                      ? "sent"
                      : "failed",
          ...(sentAt ? { sentAt } : {}),
        },
        $unset: { workerLockedUntil: 1 },
      }
    );
    return { processed: 0, status: remaining > 0 ? "queued" : failed ? "partial" : "sent" };
  }

  const currentUsers = await User.find({
    _id: { $in: pending.map((recipient) => recipient.user) },
    role: "customer",
    isActive: { $ne: false },
    marketingConsent: true,
    $or: [
      { marketingUnsubscribedAt: { $exists: false } },
      { marketingUnsubscribedAt: null },
    ],
  })
    .select("_id")
    .lean();
  const eligibleUserIds = new Set(
    currentUsers.map((user) => user._id.toString())
  );
  const skipped = pending.filter(
    (recipient) => !eligibleUserIds.has(recipient.user.toString())
  );
  if (skipped.length) {
    await MarketingCampaignRecipient.updateMany(
      { _id: { $in: skipped.map((recipient) => recipient._id) } },
      {
        $set: {
          status: "skipped",
          lastError: "Customer unsubscribed before this send.",
        },
      }
    );
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      { $inc: { skippedCount: skipped.length } }
    );
  }
  const eligiblePending = pending.filter((recipient) =>
    eligibleUserIds.has(recipient.user.toString())
  );
  if (!eligiblePending.length) {
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      { $unset: { workerLockedUntil: 1 }, $set: { status: "queued" } }
    );
    return { processed: 0, status: "queued" };
  }
  const recipientIds = eligiblePending.map((recipient) => recipient._id);
  await MarketingCampaignRecipient.updateMany(
    { _id: { $in: recipientIds } },
    { $set: { status: "processing" }, $inc: { attempts: 1 } }
  );

  try {
    const resend = getMarketingResendClient();
    const batch = await resend.batch.send(
      eligiblePending.map((recipient) => {
        const unsubscribeToken = createUnsubscribeToken(recipient.user.toString());
        const unsubscribeUrl = marketingAppUrl(
          `/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`
        );
        const oneClickUnsubscribeUrl = marketingAppUrl(
          `/api/marketing/unsubscribe?token=${encodeURIComponent(unsubscribeToken)}`
        );
        const { html, text } = buildMessage(campaign, unsubscribeUrl);
        return {
          from: `CityBike Logistics <${RESEND_FROM_EMAIL}>`,
          to: recipient.email,
          subject: campaign.subject,
          html,
          text,
          headers: {
            "List-Unsubscribe": `<${oneClickUnsubscribeUrl}>, <mailto:info@citybikelogistics.com?subject=Unsubscribe>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
          tags: [
            { name: "campaign_id", value: campaign._id.toString() },
            { name: "recipient_id", value: recipient._id.toString() },
          ],
        };
      }),
      { idempotencyKey: `citybike-campaign-${campaign._id}-${campaign.batchNumber}` }
    );

    if (batch.error) {
      throw new Error(batch.error.message);
    }
    const emailIds = batch.data?.data || [];
    if (emailIds.length !== eligiblePending.length) {
      throw new Error("Email provider returned an incomplete batch response.");
    }

    const sentAt = new Date();
    await MarketingCampaignRecipient.bulkWrite(
      eligiblePending.flatMap((recipient, index) => [
        {
          updateOne: {
            filter: { _id: recipient._id, status: "processing" },
            update: {
              $set: {
                status: "sent",
                sentAt,
                providerEmailId: emailIds[index].id,
                lastError: "",
              },
            },
          },
        },
        {
          updateOne: {
            filter: {
              _id: recipient._id,
              status: { $in: ["delivered", "bounced", "failed"] },
            },
            update: {
              $set: {
                sentAt,
                providerEmailId: emailIds[index].id,
              },
            },
          },
        },
      ])
    );
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      {
        $inc: { sentCount: emailIds.length, batchNumber: 1 },
        $unset: { workerLockedUntil: 1, lastError: 1 },
      }
    );

    const remaining = await MarketingCampaignRecipient.countDocuments({
      campaign: campaign._id,
      status: { $in: ["pending", "processing"] },
    });
    if (remaining === 0) {
      const failed = await MarketingCampaignRecipient.countDocuments({
        campaign: campaign._id,
        status: "failed",
      });
      await MarketingCampaign.updateOne(
        { _id: campaign._id },
        {
          $set: {
            status: failed
              ? failed === campaign.recipientCount
                ? "failed"
                : "partial"
              : "sent",
            sentAt: new Date(),
          },
        }
      );
    } else {
      await MarketingCampaign.updateOne(
        { _id: campaign._id },
        { $set: { status: "queued" } }
      );
    }
    return {
      processed: emailIds.length,
      status:
        remaining === 0
          ? campaign.failedCount
            ? "partial"
            : campaign.sentCount + emailIds.length > 0
              ? "sent"
              : "failed"
          : "queued",
    };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Email provider batch failed.";
    console.error(`Marketing email batch failed for campaign ${campaign._id}:`, error);
    const reachedMaxAttempts = eligiblePending.filter(
      (recipient) => (recipient.attempts || 0) + 1 >= MAX_ATTEMPTS
    );
    const retryableIds = eligiblePending
      .filter((recipient) => !reachedMaxAttempts.includes(recipient))
      .map((recipient) => recipient._id);
    const failedIds = reachedMaxAttempts.map((recipient) => recipient._id);

    if (retryableIds.length) {
      await MarketingCampaignRecipient.updateMany(
        { _id: { $in: retryableIds }, status: "processing" },
        { $set: { status: "pending", lastError: errorMessage } }
      );
    }
    if (failedIds.length) {
      await MarketingCampaignRecipient.updateMany(
        { _id: { $in: failedIds }, status: "processing" },
        {
          $set: { status: "failed", failedAt: new Date(), lastError: errorMessage },
        }
      );
      await MarketingCampaign.updateOne(
        { _id: campaign._id },
        { $inc: { failedCount: failedIds.length } }
      );
    }
    await MarketingCampaign.updateOne(
      { _id: campaign._id },
      {
        $set: { status: "queued", lastError: errorMessage },
        $unset: { workerLockedUntil: 1 },
      }
    );
    return { processed: 0, status: "queued", error: errorMessage };
  }
}

export async function ensureCampaignDeliveryProvider(
  campaignId: string
): Promise<string | null> {
  let campaign = await MarketingCampaign.findById(campaignId).lean();
  if (!campaign) return null;

  if (!campaign.deliveryProvider) {
    const hasLegacyProgress =
      campaign.sentCount > 0 ||
      campaign.batchNumber > 0 ||
      !!(await MarketingCampaignRecipient.exists({
        campaign: campaign._id,
        $or: [
          { attempts: { $gt: 0 } },
          {
            status: {
              $in: ["processing", "sent", "delivered", "bounced", "failed"],
            },
          },
        ],
      }));
    await MarketingCampaign.updateOne(
      { _id: campaign._id, deliveryProvider: { $in: [null] } },
      {
        $set: {
          deliveryProvider: hasLegacyProgress
            ? "resend_batch_legacy"
            : "resend_broadcast",
        },
      }
    );
    campaign = await MarketingCampaign.findById(campaignId).lean();
    if (!campaign) return null;
  }
  return campaign.deliveryProvider || null;
}

export async function processMarketingCampaign(
  campaignId: string,
  expectedBatchNumber?: number
): Promise<{
  processed: number;
  status: string;
  error?: string;
  deliveryProvider?: string;
}> {
  const deliveryProvider =
    await ensureCampaignDeliveryProvider(campaignId);
  if (!deliveryProvider) return { processed: 0, status: "not_found" };

  if (deliveryProvider === "resend_batch_legacy") {
    const result = await processCampaignBatch(campaignId, expectedBatchNumber);
    return { ...result, deliveryProvider };
  }

  const result = await processCampaignBroadcast(campaignId);
  return { ...result, deliveryProvider: "resend_broadcast" };
}

export async function processDueMarketingCampaigns(): Promise<{
  processedCampaigns: number;
  sentEmails: number;
}> {
  await connectDB();
  const now = new Date();
  const due = await MarketingCampaign.find({
    $or: [
      { status: "queued" },
      { status: "sending" },
      {
        status: "scheduled",
        scheduledAt: { $lte: now },
        lastError: { $not: /^QStash enqueue failed:/ },
      },
      {
        status: "preparing",
        scheduledAt: { $lte: now },
        $or: [
          { workerLockedUntil: { $lt: now } },
          { workerLockedUntil: { $exists: false } },
          { workerLockedUntil: null },
        ],
      },
    ],
  })
    .select("_id")
    .sort({ scheduledAt: 1, createdAt: 1 })
    .limit(25)
    .lean();

  let sentEmails = 0;
  let processedCampaigns = 0;
  for (const campaign of due) {
    const result = await processMarketingCampaign(campaign._id.toString());
    sentEmails += result.processed;
    processedCampaigns += 1;
    const updatedCampaign = await MarketingCampaign.findById(campaign._id)
      .select(
        "status scheduledAt batchNumber workerLockedUntil deliveryProvider"
      )
      .lean();
    if (
      updatedCampaign &&
      ["queued", "sending"].includes(updatedCampaign.status) &&
      updatedCampaign.scheduledAt
    ) {
      if (updatedCampaign.deliveryProvider === "resend_broadcast") {
        const nextBatchNumber = updatedCampaign.batchNumber + 1;
        const advanced = await MarketingCampaign.findOneAndUpdate(
          {
            _id: campaign._id,
            batchNumber: updatedCampaign.batchNumber,
            status: { $in: ["queued", "sending"] },
          },
          { $set: { batchNumber: nextBatchNumber } },
          { returnDocument: "after" }
        );
        if (!advanced) continue;
        await publishMarketingDispatch({
          dispatch: {
            campaignId: campaign._id.toString(),
            scheduledAt: updatedCampaign.scheduledAt.getTime(),
            batchNumber: nextBatchNumber,
          },
          notBefore: new Date(Date.now() + 5 * 60_000),
          retry: true,
        });
        continue;
      }
      await publishMarketingDispatch({
        dispatch: {
          campaignId: campaign._id.toString(),
          scheduledAt: updatedCampaign.scheduledAt.getTime(),
          batchNumber: updatedCampaign.batchNumber,
        },
        notBefore: updatedCampaign.workerLockedUntil,
        retry: !!result.error || result.processed === 0,
      });
    }
  }
  return { processedCampaigns, sentEmails };
}

export function getMarketingWorkerAuthorization(
  authorization: string | null
): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && authorization === `Bearer ${secret}`;
}

