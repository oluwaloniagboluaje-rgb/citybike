import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import Order from "@/models/order";
import User from "@/models/User";
import WalletTransaction from "@/models/walletTransaction";
import { ensureReferralRewardForCustomer } from "@/libs/referrals";

class InsufficientWalletBalanceError extends Error {}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json(
      { error: "Only customers can pay for deliveries with a wallet." },
      { status: 403 }
    );
  }

  await connectDB();
  const { id } = await params;
  const session = await mongoose.startSession();
  let newBalanceKobo = 0;
  let referralCustomerId: string | null = null;
  try {
    await session.withTransaction(async () => {
      const order = await Order.findOne({
        _id: id,
        customer: auth.userId,
        paymentMethod: "wallet",
        paymentStatus: { $in: ["pending", "failed", "abandoned"] },
      }).session(session);
      if (!order) {
        const alreadyPaid = await Order.exists({
          _id: id,
          customer: auth.userId,
          paymentMethod: "wallet",
          paymentStatus: "paid",
        }).session(session);
        if (alreadyPaid) {
          const user = await User.findById(auth.userId)
            .select("walletBalanceKobo")
            .session(session)
            .lean();
          newBalanceKobo = user?.walletBalanceKobo ?? 0;
          return;
        }
        throw new Error("Payable order was not found.");
      }
      if (
        typeof order.price !== "number" ||
        !Number.isSafeInteger(order.price) ||
        order.price <= 0
      ) {
        throw new Error("This order does not have a payable price.");
      }

      const amountKobo = order.price * 100;
      if (!Number.isSafeInteger(amountKobo)) {
        throw new Error("The order amount is invalid.");
      }
      const userUpdate = await User.updateOne(
        { _id: auth.userId, walletBalanceKobo: { $gte: amountKobo } },
        { $inc: { walletBalanceKobo: -amountKobo } },
        { session }
      );
      if (userUpdate.modifiedCount !== 1) {
        throw new InsufficientWalletBalanceError(
          "Your wallet balance is not enough to pay for this delivery."
        );
      }

      const paymentReference = `wallet_order_${randomUUID().replace(/-/g, "")}`;
      order.paymentStatus = "paid";
      order.paymentReference = paymentReference;
      await order.save({ session });
      if (["delivered", "delivery_confirmed", "delivered_by_courier"].includes(order.status)) {
        referralCustomerId = auth.userId;
      }
      await WalletTransaction.create(
        [
          {
            user: auth.userId,
            type: "delivery_payment",
            status: "completed",
            amountKobo,
            reference: paymentReference,
            order: order._id,
            description: `Payment for delivery ${order.trackingNumber}`,
          },
        ],
        { session }
      );
      const updatedUser = await User.findById(auth.userId)
        .select("walletBalanceKobo")
        .session(session)
        .lean();
      newBalanceKobo = updatedUser?.walletBalanceKobo ?? 0;
    });
  } catch (error) {
    if (error instanceof InsufficientWalletBalanceError) {
      return NextResponse.json({ error: error.message }, { status: 402 });
    }
    if (error instanceof Error && error.message === "Payable order was not found.") {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    if (error instanceof Error && error.message === "This order does not have a payable price.") {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    console.error("Wallet delivery payment failed", error);
    return NextResponse.json(
      { error: "Could not complete wallet payment." },
      { status: 500 }
    );
  } finally {
    await session.endSession();
  }

  if (referralCustomerId) {
    try {
      await ensureReferralRewardForCustomer(referralCustomerId);
    } catch (referralError) {
      console.error("Could not update referral delivery progress:", referralError);
    }
  }

  return NextResponse.json({ success: true, balanceKobo: newBalanceKobo });
}
