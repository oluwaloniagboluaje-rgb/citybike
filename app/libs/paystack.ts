import { createHmac, timingSafeEqual } from "node:crypto";
import mongoose from "mongoose";
import { z } from "zod";
import User from "@/models/User";
import WalletTransaction from "@/models/walletTransaction";

const PAYSTACK_API = "https://api.paystack.co";

const initializeSchema = z.object({
  status: z.boolean(),
  message: z.string().optional(),
  data: z.object({
    authorization_url: z.string().url(),
    reference: z.string(),
  }),
});

const verifySchema = z.object({
  status: z.boolean(),
  message: z.string().optional(),
  data: z.object({
    status: z.string(),
    reference: z.string(),
    amount: z.number().int().nonnegative(),
    currency: z.string(),
  }),
});

export class PaystackConfigurationError extends Error {
  constructor() {
    super("Paystack is not configured. Add PAYSTACK_SECRET_KEY to the server environment.");
    this.name = "PaystackConfigurationError";
  }
}

function getSecretKey() {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    throw new PaystackConfigurationError();
  }
  return secretKey;
}

export async function initializePaystackTransaction(input: {
  email: string;
  amountKobo: number;
  reference: string;
  callbackUrl: string;
  metadata: Record<string, string>;
}) {
  const response = await fetch(`${PAYSTACK_API}/transaction/initialize`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${getSecretKey()}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: input.email,
      amount: input.amountKobo,
      currency: "NGN",
      reference: input.reference,
      callback_url: input.callbackUrl,
      channels: ["card", "bank", "bank_transfer"],
      metadata: input.metadata,
    }),
    cache: "no-store",
  });
  const payload: unknown = await response.json();
  const parsed = initializeSchema.safeParse(payload);
  if (!response.ok || !parsed.success || !parsed.data.status) {
    throw new Error(
      parsed.success
        ? parsed.data.message || "Paystack could not initialize this payment."
        : "Paystack returned an invalid initialization response."
    );
  }
  return parsed.data.data;
}

export async function verifyPaystackTransaction(reference: string) {
  const response = await fetch(
    `${PAYSTACK_API}/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: { Authorization: `Bearer ${getSecretKey()}` },
      cache: "no-store",
    }
  );
  const payload: unknown = await response.json();
  const parsed = verifySchema.safeParse(payload);
  if (!response.ok || !parsed.success || !parsed.data.status) {
    throw new Error(
      parsed.success
        ? parsed.data.message || "Paystack could not verify this payment."
        : "Paystack returned an invalid verification response."
    );
  }
  return parsed.data.data;
}

export function isValidPaystackSignature(
  payload: string,
  signature: string | null
) {
  if (!signature) return false;
  const expected = createHmac("sha512", getSecretKey())
    .update(payload)
    .digest();
  const actual = Buffer.from(signature, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function completeWalletTopUp(
  reference: string,
  verifiedAmountKobo: number
) {
  const session = await mongoose.startSession();
  let wasCompleted = false;
  try {
    await session.withTransaction(async () => {
      const transaction = await WalletTransaction.findOneAndUpdate(
        {
          reference,
          type: "top_up",
          status: "pending",
          amountKobo: verifiedAmountKobo,
        },
        { $set: { status: "completed" } },
        { returnDocument: "after", session }
      );
      if (!transaction) {
        const alreadyCompleted = await WalletTransaction.exists({
          reference,
          type: "top_up",
          status: "completed",
          amountKobo: verifiedAmountKobo,
        }).session(session);
        if (alreadyCompleted) {
          wasCompleted = true;
          return;
        }
        throw new Error("Wallet top-up reference or amount does not match.");
      }

      const update = await User.updateOne(
        { _id: transaction.user },
        { $inc: { walletBalanceKobo: transaction.amountKobo } },
        { session }
      );
      if (update.matchedCount !== 1) {
        throw new Error("The wallet owner could not be found.");
      }
    });
  } finally {
    await session.endSession();
  }
  return { alreadyCompleted: wasCompleted };
}
