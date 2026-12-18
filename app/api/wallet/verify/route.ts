import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import {
  completeWalletTopUp,
  PaystackConfigurationError,
  verifyPaystackTransaction,
} from "@/libs/paystack";
import WalletTransaction from "@/models/walletTransaction";

const verifySchema = z.object({
  reference: z.string().min(1).max(100),
});

export async function POST(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json(
      { error: "Only customers can verify wallet top-ups." },
      { status: 403 }
    );
  }

  const parsed = verifySchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid reference." },
      { status: 400 }
    );
  }

  await connectDB();
  const pending = await WalletTransaction.findOne({
    user: auth.userId,
    reference: parsed.data.reference,
    type: "top_up",
    status: "pending",
  }).lean();
  if (!pending) {
    const completed = await WalletTransaction.exists({
      user: auth.userId,
      reference: parsed.data.reference,
      type: "top_up",
      status: "completed",
    });
    if (completed) return NextResponse.json({ success: true, alreadyCompleted: true });
    return NextResponse.json(
      { error: "Pending wallet top-up was not found." },
      { status: 404 }
    );
  }

  try {
    const payment = await verifyPaystackTransaction(parsed.data.reference);
    if (
      payment.status !== "success" ||
      payment.currency !== "NGN" ||
      payment.amount !== pending.amountKobo ||
      payment.reference !== pending.reference
    ) {
      return NextResponse.json(
        { error: "Paystack payment does not match this wallet top-up." },
        { status: 409 }
      );
    }

    await completeWalletTopUp(payment.reference, payment.amount);
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof PaystackConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Wallet top-up verification failed", error);
    return NextResponse.json(
      { error: "Could not verify this wallet top-up." },
      { status: 502 }
    );
  }
}
