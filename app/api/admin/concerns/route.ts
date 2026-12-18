import { NextRequest, NextResponse } from "next/server";
import { getUserFromRequest } from "@/libs/auth";
import { connectDB } from "@/libs/mongodb";
import Concern from "@/models/concern";

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await connectDB();
  const concerns = await Concern.find()
    .populate("customer", "name email phone")
    .sort({ status: 1, createdAt: -1 })
    .lean();
  return NextResponse.json({ concerns });
}
