import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import User from "@/models/User";
import { verifyUnsubscribeToken } from "@/libs/marketingConsent";
import { syncMarketingContactConsent } from "@/libs/resendMarketing";

export async function POST(request: NextRequest) {
  const token =
    request.nextUrl.searchParams.get("token") ||
    (await request.json().catch(() => null))?.token;
  if (typeof token !== "string") {
    return NextResponse.json({ error: "Invalid unsubscribe link." }, { status: 400 });
  }
  const userId = verifyUnsubscribeToken(token);
  if (!userId) {
    return NextResponse.json(
      { error: "This unsubscribe link is invalid or has expired." },
      { status: 400 }
    );
  }

  await connectDB();
  const result = await User.updateOne(
    { _id: userId, role: "customer" },
    {
      $set: {
        marketingConsent: false,
        marketingUnsubscribedAt: new Date(),
      },
    }
  );
  if (!result.matchedCount) {
    return NextResponse.json({ error: "Customer account not found." }, { status: 404 });
  }
  const customer = await User.findById(userId).select("email name").lean();
  if (customer) {
    try {
      await syncMarketingContactConsent({
        email: customer.email,
        name: customer.name,
        consented: false,
      });
    } catch (error) {
      console.error("Marketing contact unsubscribe sync failed:", error);
      return NextResponse.json(
        {
          error:
            "You have been unsubscribed in CityBike Logistics, but Resend could not be updated. Please contact support.",
        },
        { status: 502 }
      );
    }
  }
  return NextResponse.json({ success: true });
}
