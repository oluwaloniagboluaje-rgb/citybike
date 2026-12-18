import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest } from "@/libs/auth";
import { connectDB } from "@/libs/mongodb";
import Concern from "@/models/concern";

const updateConcernSchema = z
  .object({
    adminResponse: z.string().trim().min(1).max(5000).optional(),
    status: z.enum(["open", "resolved"]).optional(),
  })
  .refine(
    (update) => update.adminResponse !== undefined || update.status !== undefined,
    "Add a response or change the concern status."
  );

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "admin") {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = updateConcernSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid concern update." },
      { status: 400 }
    );
  }

  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid concern ID." }, { status: 400 });
  }
  await connectDB();
  const concern = await Concern.findById(id);
  if (!concern) {
    return NextResponse.json({ error: "Concern not found." }, { status: 404 });
  }

  if (parsed.data.adminResponse !== undefined) {
    concern.adminResponse = parsed.data.adminResponse;
    concern.adminRespondedAt = new Date();
  }
  if (parsed.data.status !== undefined) {
    concern.status = parsed.data.status;
    concern.resolvedAt =
      parsed.data.status === "resolved" ? new Date() : undefined;
  }
  await concern.save();

  return NextResponse.json({ concern: concern.toObject() });
}
