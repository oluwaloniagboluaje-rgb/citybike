import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import { initializePaystackTransaction, PaystackConfigurationError } from "@/libs/paystack";
import User from "@/models/User";
import WalletTransaction from "@/models/walletTransaction";

const topUpSchema = z.object({
  amountNaira: z.number().int().min(100).max(5_000_000),
});

export async function POST(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json(
      { error: "Only customers can fund a wallet." },
      { status: 403 }
    );
  }

  const parsed = topUpSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid top-up amount." },
      { status: 400 }
    );
  }

  await connectDB();
  const user = await User.findById(auth.userId).select("email").lean();
  if (!user) {
    return NextResponse.json({ error: "Account not found" }, { status: 404 });
  }

  const reference = `wallet_${randomUUID().replace(/-/g, "")}`;
  const amountKobo = parsed.data.amountNaira * 100;
  const transaction = await WalletTransaction.create({
    user: auth.userId,
    type: "top_up",
    status: "pending",
    amountKobo,
    reference,
    description: "Wallet top-up",
  });

  try {
    const initialized = await initializePaystackTransaction({
      email: user.email,
      amountKobo,
      reference,
      callbackUrl: new URL(
        "/dashboard/customer?wallet=verify",
        req.nextUrl.origin
      ).toString(),
      metadata: {
        type: "wallet_top_up",
        userId: auth.userId,
        transactionId: transaction._id.toString(),
      },
    });
    return NextResponse.json({
      authorizationUrl: initialized.authorization_url,
      reference: initialized.reference,
    });
  } catch (error) {
    await WalletTransaction.updateOne(
      { _id: transaction._id, status: "pending" },
      { $set: { status: "failed" } }
    );
    if (error instanceof PaystackConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Could not initialize wallet top-up", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not initialize wallet top-up.",
      },
      { status: 502 }
    );
  }
}
