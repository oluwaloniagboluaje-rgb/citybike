import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest } from "@/libs/auth";
import { connectDB } from "@/libs/mongodb";
import { CONCERN_CATEGORIES } from "@/libs/concernCategories";
import Concern from "@/models/concern";
import Order from "@/models/order";

const createConcernSchema = z.object({
  orderIdentifier: z.string().trim().min(1).max(100),
  category: z.enum(CONCERN_CATEGORIES),
  details: z.string().trim().min(10).max(5000),
  imageUrls: z.array(z.string().url()).max(5).default([]),
});

function isConcernImageUrl(value: string) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!supabaseUrl) return false;
  try {
    const url = new URL(value);
    const storageOrigin = new URL(supabaseUrl).origin;
    return (
      url.origin === storageOrigin &&
      url.pathname.startsWith(
        "/storage/v1/object/public/package-photos/concerns/"
      )
    );
  } catch {
    return false;
  }
}

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const concerns = await Concern.find({ customer: auth.userId })
    .sort({ createdAt: -1 })
    .lean();
  return NextResponse.json({ concerns });
}

export async function POST(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Only customers can raise a concern." }, { status: 403 });
  }

  const parsed = createConcernSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid concern details." },
      { status: 400 }
    );
  }
  if (parsed.data.imageUrls.some((url) => !isConcernImageUrl(url))) {
    return NextResponse.json(
      { error: "Supporting images must be uploaded through the CityBike image storage." },
      { status: 400 }
    );
  }

  await connectDB();
  const orderIdentifier = parsed.data.orderIdentifier;
  const orderFilter = mongoose.Types.ObjectId.isValid(orderIdentifier)
    ? { _id: orderIdentifier }
    : { trackingNumber: orderIdentifier.toUpperCase() };
  const order = await Order.findOne({
    ...orderFilter,
    customer: auth.userId,
  }).select("_id trackingNumber");

  if (!order) {
    return NextResponse.json(
      { error: "No order belonging to your account matches that order ID or tracking number." },
      { status: 404 }
    );
  }

  const concern = await Concern.create({
    customer: auth.userId,
    order: order._id,
    trackingNumber: order.trackingNumber,
    category: parsed.data.category,
    details: parsed.data.details,
    imageUrls: parsed.data.imageUrls,
  });

  return NextResponse.json(
    {
      concern: concern.toObject(),
      message: "Your concern was submitted.",
    },
    { status: 201 }
  );
}
