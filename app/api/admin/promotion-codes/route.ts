import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import PromotionCode from "@/models/promotionCode";

const createSchema = z
  .object({
    code: z.string().trim().min(3).max(24).regex(/^[A-Za-z0-9_-]+$/),
    discountType: z.enum(["percentage", "fixed"]),
    discountValue: z.number().positive(),
    expiresAt: z.string().datetime().optional(),
    maxUses: z.number().int().positive().optional(),
  })
  .superRefine((value, context) => {
    if (value.discountType === "percentage" && value.discountValue > 100) {
      context.addIssue({
        code: "custom",
        path: ["discountValue"],
        message: "Percentage discounts cannot exceed 100%.",
      });
    }
    if (
      value.discountType === "fixed" &&
      !Number.isSafeInteger(value.discountValue)
    ) {
      context.addIssue({
        code: "custom",
        path: ["discountValue"],
        message: "Fixed discounts must be whole naira amounts.",
      });
    }
    if (value.expiresAt && new Date(value.expiresAt) <= new Date()) {
      context.addIssue({
        code: "custom",
        path: ["expiresAt"],
        message: "Expiry must be a future date.",
      });
    }
  });

const updateSchema = z.object({
  codeId: z.string().regex(/^[a-f\d]{24}$/i),
  isActive: z.boolean(),
});

function isAdmin(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return { error: NextResponse.json({ error: "Unauthorized" }, { status: 401 }) };
  }
  if (auth.role !== "admin") {
    return { error: NextResponse.json({ error: "Forbidden" }, { status: 403 }) };
  }
  return { auth };
}

export async function GET(req: NextRequest) {
  const authResult = isAdmin(req);
  if ("error" in authResult) return authResult.error;
  await connectDB();
  const codes = await PromotionCode.find()
    .sort({ createdAt: -1 })
    .limit(200)
    .select("code discountType discountValue expiresAt maxUses usageCount isActive createdAt")
    .lean();
  return NextResponse.json({ codes });
}

export async function POST(req: NextRequest) {
  const authResult = isAdmin(req);
  if ("error" in authResult) return authResult.error;
  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid discount code." },
      { status: 400 }
    );
  }

  await connectDB();
  try {
    const code = await PromotionCode.create({
      ...parsed.data,
      code: parsed.data.code.toUpperCase(),
      expiresAt: parsed.data.expiresAt
        ? new Date(parsed.data.expiresAt)
        : undefined,
      createdBy: authResult.auth.userId,
    });
    return NextResponse.json({ code }, { status: 201 });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === 11000
    ) {
      return NextResponse.json(
        { error: "A promotional code with that name already exists." },
        { status: 409 }
      );
    }
    throw error;
  }
}

export async function PATCH(req: NextRequest) {
  const authResult = isAdmin(req);
  if ("error" in authResult) return authResult.error;
  const parsed = updateSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid code update." },
      { status: 400 }
    );
  }

  await connectDB();
  const code = await PromotionCode.findByIdAndUpdate(
    parsed.data.codeId,
    { $set: { isActive: parsed.data.isActive } },
    { returnDocument: "after", runValidators: true }
  )
    .select("code discountType discountValue expiresAt maxUses usageCount isActive createdAt")
    .lean();
  if (!code) {
    return NextResponse.json({ error: "Promotional code was not found." }, { status: 404 });
  }
  return NextResponse.json({ code });
}
