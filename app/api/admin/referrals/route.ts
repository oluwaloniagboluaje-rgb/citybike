import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import ReferralReward from "@/models/referralReward";
import User from "@/models/User";
import WalletTransaction from "@/models/walletTransaction";

const reviewSchema = z.object({
  rewardId: z.string().regex(/^[a-f\d]{24}$/i),
  action: z.enum(["approve", "reject"]),
  note: z.string().trim().max(500).optional(),
});

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  await connectDB();
  const rewards = await ReferralReward.find({ status: "pending" })
    .sort({ createdAt: 1 })
    .limit(100)
    .populate("referrer", "name email")
    .populate("referredCustomer", "name email")
    .lean();
  return NextResponse.json({ rewards });
}

export async function POST(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (auth.role !== "admin") return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const parsed = reviewSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid referral review." },
      { status: 400 }
    );
  }

  await connectDB();
  const session = await mongoose.startSession();
  try {
    await session.withTransaction(async () => {
      const reward = await ReferralReward.findById(parsed.data.rewardId).session(session);
      if (!reward) throw new Error("Referral reward was not found.");
      if (reward.status !== "pending") throw new Error("Referral reward has already been reviewed.");

      reward.status = parsed.data.action === "approve" ? "approved" : "rejected";
      reward.reviewedBy = new mongoose.Types.ObjectId(auth.userId);
      reward.reviewedAt = new Date();
      reward.reviewNote = parsed.data.note;
      await reward.save({ session });

      if (parsed.data.action === "approve") {
        const userUpdate = await User.updateOne(
          { _id: reward.referrer },
          { $inc: { walletBalanceKobo: reward.amountKobo } },
          { session }
        );
        if (userUpdate.matchedCount !== 1) {
          throw new Error("Referrer account could not be found.");
        }
        await WalletTransaction.create(
          [
            {
              user: reward.referrer,
              type: "referral_reward",
              status: "completed",
              amountKobo: reward.amountKobo,
              reference: `referral_reward_${reward._id}`,
              description: "Approved referral delivery reward",
            },
          ],
          { session }
        );
      }
    });
  } catch (error) {
    if (error instanceof Error && error.message === "Referral reward was not found.") {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message === "Referral reward has already been reviewed.") {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Referral review failed", error);
    return NextResponse.json({ error: "Could not review referral reward." }, { status: 500 });
  } finally {
    await session.endSession();
  }
  return NextResponse.json({ success: true });
}
