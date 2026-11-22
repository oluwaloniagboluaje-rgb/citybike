import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import User from "@/models/User";
import { z } from "zod";
import { syncMarketingContactConsent } from "@/libs/resendMarketing";

const preferenceSchema = z.object({
  marketingConsent: z.boolean(),
});

export async function GET(request: NextRequest) {
  const auth = getUserFromRequest(request);
  if (!auth || auth.role !== "customer") {
    return NextResponse.json({ error: "Customer sign-in required." }, { status: 401 });
  }
  await connectDB();
  const customer = await User.findById(auth.userId)
    .select("role isActive marketingConsent marketingConsentAt marketingUnsubscribedAt")
    .lean();
  if (!customer || customer.role !== "customer" || customer.isActive === false) {
    return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
  }
  return NextResponse.json({
    marketingConsent:
      customer.marketingConsent === true && !customer.marketingUnsubscribedAt,
    marketingConsentAt: customer.marketingConsentAt || null,
  });
}

export async function POST(request: NextRequest) {
  const auth = getUserFromRequest(request);
  if (!auth || auth.role !== "customer") {
    return NextResponse.json({ error: "Customer sign-in required." }, { status: 401 });
  }
  const parsed = preferenceSchema.safeParse(
    await request.json().catch(() => null)
  );
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid marketing preference." }, { status: 400 });
  }

  await connectDB();
  const update = parsed.data.marketingConsent
    ? {
        $set: {
          marketingConsent: true,
          marketingConsentAt: new Date(),
        },
        $unset: { marketingUnsubscribedAt: 1 },
      }
    : {
        $set: {
          marketingConsent: false,
          marketingUnsubscribedAt: new Date(),
        },
      };
  const result = await User.updateOne(
    {
      _id: auth.userId,
      role: "customer",
      isActive: { $ne: false },
    },
    update
  );
  if (!result.matchedCount) {
    return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
  }
  const customer = await User.findById(auth.userId).select("email name").lean();
  if (customer) {
    try {
      await syncMarketingContactConsent({
        email: customer.email,
        name: customer.name,
        consented: parsed.data.marketingConsent,
      });
    } catch (error) {
      console.error("Marketing contact consent sync failed:", error);
      return NextResponse.json(
        {
          error:
            "Your preference was saved, but Resend could not be updated. Please retry or contact support.",
        },
        { status: 502 }
      );
    }
  }
  return NextResponse.json({ marketingConsent: parsed.data.marketingConsent });
}
