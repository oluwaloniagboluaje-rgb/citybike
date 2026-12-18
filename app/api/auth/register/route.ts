import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import User from "@/models/User";
import {
  hashPassword,
  signToken,
  AUTH_COOKIE_NAME,
  resolveUserRole,
} from "@/libs/auth";
import { sendMail, getWelcomeEmail } from "@/libs/mailer";
import { syncMarketingContactConsent } from "@/libs/resendMarketing";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import mongoose from "mongoose";

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  phone: z.string().min(6),
  role: z.enum(["customer", "admin", "driver"]).default("customer"),
  vehicleType: z.string().optional(),
  referralCode: z.string().trim().max(24).optional(),
  marketingConsent: z.boolean().default(false),
});

export async function POST(req: NextRequest) {
  try {
    await connectDB();
    const body = await req.json();
    const parsed = registerSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const {
      name,
      email,
      password,
      phone,
      role,
      vehicleType,
      referralCode: submittedReferralCode,
      marketingConsent,
    } = parsed.data;
    const effectiveRole = resolveUserRole(email, role);

    const existing = await User.findOne({ email });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    let referrer: typeof existing = null;
    if (submittedReferralCode && effectiveRole === "customer") {
      const code = submittedReferralCode.toUpperCase();
      referrer = await User.findOne({ referralCode: code, role: "customer" });
      if (!referrer && /^[a-f\d]{24}$/i.test(code) && mongoose.Types.ObjectId.isValid(code)) {
        referrer = await User.findOne({ _id: code, role: "customer" });
      }
      if (!referrer) {
        return NextResponse.json(
          { error: "That referral code is invalid." },
          { status: 400 }
        );
      }
    }

    let customerReferralCode: string | undefined;
    if (effectiveRole === "customer") {
      for (let attempt = 0; attempt < 5; attempt++) {
        const candidate = randomUUID().replace(/-/g, "").slice(0, 10).toUpperCase();
        if (!(await User.exists({ referralCode: candidate }))) {
          customerReferralCode = candidate;
          break;
        }
      }
      if (!customerReferralCode) {
        return NextResponse.json(
          { error: "Could not create your account right now. Please try again." },
          { status: 503 }
        );
      }
    }

    const hashed = await hashPassword(password);
    const user = await User.create({
      name,
      email,
      password: hashed,
      phone,
      role: effectiveRole,
      referralCode: customerReferralCode,
      referredBy: referrer?._id,
      marketingConsent:
        effectiveRole === "customer" && marketingConsent,
      marketingConsentAt:
        effectiveRole === "customer" && marketingConsent
          ? new Date()
          : undefined,
      vehicleType: effectiveRole === "driver" ? vehicleType : undefined,
      isAvailable: effectiveRole === "driver" ? true : undefined,
    });

    if (effectiveRole === "customer" && marketingConsent) {
      try {
        await syncMarketingContactConsent({
          email: user.email,
          name: user.name,
          consented: true,
        });
      } catch (error) {
        console.error("Marketing contact creation failed:", error);
      }
    }

    try {
      const welcome = getWelcomeEmail(user.name, user.role);
      await sendMail({ to: user.email, subject: welcome.subject, html: welcome.html });
    } catch (mailError) {
      console.error("Welcome email failed:", mailError);
    }

    const token = signToken({
      userId: user._id.toString(),
      role: user.role,
      name: user.name,
      email: user.email,
    });

    const res = NextResponse.json({
      user: {
        userId: user._id.toString(),
        role: user.role,
        name: user.name,
        email: user.email,
      },
    });

    res.cookies.set(AUTH_COOKIE_NAME, token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return res;
  } catch (err) {
    console.error(err);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}