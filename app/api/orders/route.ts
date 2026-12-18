import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectDB } from "@/libs/mongodb";
import Order, { type IOrder } from "@/models/order";
import User from "@/models/User";
import PromotionCode from "@/models/promotionCode";
import { getUserFromRequest } from "@/libs/auth";
import { serverBroadcast, ADMIN_NOTIFICATIONS_CHANNEL } from "@/libs/broadcast";
import { generateTrackingNumber } from "@/libs/tracking";
import {
  haversineDistanceKm,
  requiresCustomerServiceQuote,
} from "@/libs/pricing";
import {
  calculateOrderPricing,
  getEffectiveServiceType,
  type OrderPricingResult,
} from "@/libs/orderPricing";
import { estimateTransitDurationMs } from "@/libs/eta";
import { sendMail, getOrderCreatedEmail, getAdminNewOrderEmail } from "@/libs/mailer";
import { sendSms } from "@/libs/notify";
import { locationSchema } from "@/libs/locationSchema";
import { z } from "zod";
import { calculateDiscountAmount } from "@/libs/discounts";

const ukToNigeriaCategoriesSchema = z
  .object({
    generalGoodsWeightKg: z.number().min(0).max(10000),
    phoneCount: z.number().int().min(0).max(1000),
    laptopCount: z.number().int().min(0).max(1000),
    ipadCount: z.number().int().min(0).max(1000),
  })
  .refine(
    (categories) =>
      categories.generalGoodsWeightKg > 0 ||
      categories.phoneCount > 0 ||
      categories.laptopCount > 0 ||
      categories.ipadCount > 0,
    "Select at least one UK-to-Nigeria shipping category."
  );

// Referencing User here (even trivially) prevents production bundlers
// from tree-shaking this import, which would otherwise silently drop
// the mongoose.model("User", ...) registration and break populate().
void User;

const createOrderSchema = z.object({
  pickup: locationSchema,
  dropoff: locationSchema,
  serviceType: z
    .enum([
      "local",
      "interstate",
      "international",
      "dhl_express",
      "ecommerce",
      "errand",
      "corporate",
    ])
    .default("local"),
  shippingSpeed: z.enum(["standard", "express"]).default("standard"),
  packageDescription: z.string().min(1),
  packageSize: z.enum(["small", "medium", "large"]).default("small"),
  weightKg: z.number().positive().optional(),
  recipientName: z.string().min(1),
  recipientPhone: z.string().min(1),
  recipientPhoneCode: z.string().optional(),
  senderEmail: z.string().email(),
  recipientEmail: z.string().email().optional(),
  alternativePhone: z.string().trim().max(32).optional(),
  declaredItemValueNaira: z.number().min(0).max(Number.MAX_SAFE_INTEGER).optional(),
  discountCode: z.string().trim().min(3).max(24).optional(),
  ukToNigeriaCategories: ukToNigeriaCategoriesSchema.optional(),
  paymentMethod: z.enum(["bank_transfer", "paystack", "wallet"]),
});

class InvalidPromotionCodeError extends Error {}

// Interstate orders are tracked manually by the admin at every stage, so
// an automatic ETA estimate doesn't apply — the admin communicates timing
// directly. Local orders never had automatic ETA display either since
// they're WhatsApp-coordinated, but ETA is still calculated/stored for
// them today; only interstate is explicitly excluded here per request.
const NO_AUTO_ETA_TYPES = new Set(["interstate"]);

export async function GET(req: NextRequest) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await connectDB();

  let filter = {};
  if (auth.role === "customer") {
    filter = { customer: auth.userId };
  } else if (auth.role === "driver") {
    filter = { driver: auth.userId };
  }

  const orders = await Order.find(filter)
    .populate("customer", "name phone email")
    .populate("driver", "name phone")
    .sort({ createdAt: -1 })
    .lean();

  const sanitizedOrders = orders.map((order) =>
    normalizeSenderFieldsForResponse(order)
  );

  return NextResponse.json({ orders: sanitizedOrders });
}

async function createUniqueTrackingNumber(originCity: string): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const candidate = generateTrackingNumber(originCity);
    const existing = await Order.findOne({ trackingNumber: candidate }).lean();
    if (!existing) return candidate;
  }
  throw new Error("Could not generate a unique tracking number");
}

function normalizePhoneNumber(
  phone?: string | null,
  countryCode?: string | null
): string | null {
  if (!phone) {
    return null;
  }

  let cleanPhone = phone.trim();

  if (!cleanPhone) {
    return null;
  }

  let cleanCode = countryCode?.trim() || "";

  cleanPhone = cleanPhone.replace(/[^\d+]/g, "");
  cleanCode = cleanCode.replace(/[^\d+]/g, "");

  if (cleanPhone.startsWith("+")) {
    return cleanPhone;
  }

  if (cleanCode) {
    if (!cleanCode.startsWith("+")) {
      cleanCode = `+${cleanCode}`;
    }

    cleanCode = `+${cleanCode.replace(/\+/g, "")}`;

    const numericCode = cleanCode.slice(1);

    if (cleanPhone.startsWith(numericCode)) {
      return `+${cleanPhone}`;
    }

    if (cleanPhone.startsWith("0")) {
      cleanPhone = cleanPhone.substring(1);
    }

    return `${cleanCode}${cleanPhone}`;
  }

  if (cleanPhone.startsWith("00")) {
    return `+${cleanPhone.substring(2)}`;
  }

  return cleanPhone;
}

function normalizeSenderFieldsForResponse<T extends {
  isAdminCreated?: boolean;
  senderName?: string | null;
  senderPhone?: string | null;
  recipientName?: string | null;
  recipientPhone?: string | null;
  customer?: { name?: string | null } | null;
}>(order: T): T {
  if (!order?.isAdminCreated) {
    return order;
  }

  const senderName = order.senderName?.trim() || "";
  const senderPhone = order.senderPhone?.trim() || "";
  const recipientName = order.recipientName?.trim() || "";
  const recipientPhone = order.recipientPhone?.trim() || "";
  const customerName =
    order.customer && typeof order.customer === "object" && order.customer.name
      ? order.customer.name.trim()
      : "";

  const senderPhoneDigits = senderPhone
    .replace(/\D/g, "")
    .replace(/^234/, "");

  const hasStaleCityBikeSender =
    senderName.toLowerCase().includes("citybike") ||
    senderPhoneDigits === "9152661473" ||
    senderPhoneDigits === "09152661473";

  if (!hasStaleCityBikeSender && senderName && senderPhone) {
    return order;
  }

  return {
    ...order,
    senderName:
      senderName && !hasStaleCityBikeSender
        ? senderName
        : recipientName || customerName || senderName || undefined,
    senderPhone:
      senderPhone && !hasStaleCityBikeSender
        ? senderPhone
        : recipientPhone || senderPhone || undefined,
  };
}

function getTrackingUrl(
  req: NextRequest,
  trackingNumber: string
): string {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    `${req.nextUrl.protocol}//${req.nextUrl.host}`;

  return `${baseUrl}/track?tracking=${encodeURIComponent(
    trackingNumber
  )}`;
}

export async function POST(req: NextRequest) {
  try {
    const auth = getUserFromRequest(req);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (auth.role !== "customer") {
      return NextResponse.json(
        { error: "Only customers can create orders" },
        { status: 403 }
      );
    }

    await connectDB();

    const body = await req.json();
    const parsed = createOrderSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const {
      pickup: submittedPickup,
      dropoff: submittedDropoff,
      serviceType,
      shippingSpeed,
      packageSize,
      weightKg,
      ukToNigeriaCategories,
    } = parsed.data;

    const pickup = submittedPickup;
    const dropoff = submittedDropoff;
    const isInternational =
      pickup.country.trim().toLowerCase() !== dropoff.country.trim().toLowerCase();

    const finalServiceType = getEffectiveServiceType(
      serviceType,
      pickup,
      dropoff
    );
    const isUkToNigeriaShipment =
      finalServiceType === "international" &&
      pickup.country.trim().toLowerCase() === "united kingdom" &&
      dropoff.country.trim().toLowerCase() === "nigeria";

    if (isUkToNigeriaShipment && !ukToNigeriaCategories) {
      return NextResponse.json(
        { error: "Select the UK-to-Nigeria shipment categories." },
        { status: 400 }
      );
    }
    if (!isUkToNigeriaShipment && ukToNigeriaCategories) {
      return NextResponse.json(
        { error: "UK-to-Nigeria categories are only valid for that route." },
        { status: 400 }
      );
    }
    if (isUkToNigeriaShipment && parsed.data.paymentMethod !== "bank_transfer") {
      return NextResponse.json(
        { error: "UK-to-Nigeria shipments are registered without upfront payment." },
        { status: 400 }
      );
    }

    if (serviceType === "interstate") {
      if (
        pickup.country.trim().toLowerCase() !== "nigeria" ||
        dropoff.country.trim().toLowerCase() !== "nigeria"
      ) {
        return NextResponse.json(
          { error: "Interstate rates are available for deliveries within Nigeria." },
          { status: 400 }
        );
      }
      if (!weightKg || weightKg > 4) {
        return NextResponse.json(
          { error: "Interstate delivery is priced for parcels weighing up to 4 kg." },
          { status: 400 }
        );
      }
    }

    if (
      finalServiceType === "international" &&
      !isUkToNigeriaShipment &&
      !weightKg
    ) {
      return NextResponse.json(
        { error: "Package weight (kg) is required for international shipments" },
        { status: 400 }
      );
    }

    if (
      finalServiceType === "international" &&
      !isUkToNigeriaShipment &&
      weightKg &&
      requiresCustomerServiceQuote({
        pickupCountry: pickup.country,
        dropoffCountry: dropoff.country,
        shippingSpeed,
        weightKg,
      })
    ) {
      return NextResponse.json(
        {
          error:
            "For express shipments above 5kg, please contact customer service for a personalized shipping quote.",
        },
        { status: 400 }
      );
    }

    let distanceKm: number | undefined;
    if (
      typeof pickup.lat === "number" &&
      typeof pickup.lng === "number" &&
      typeof dropoff.lat === "number" &&
      typeof dropoff.lng === "number"
    ) {
      distanceKm = haversineDistanceKm(
        pickup.lat,
        pickup.lng,
        dropoff.lat,
        dropoff.lng
      );
    }
    const trackingNumber = await createUniqueTrackingNumber(pickup.city);

    // Local/interstate orders skip automatic pricing entirely — payment
    // amount is communicated directly to the customer on WhatsApp.
    let pricing: OrderPricingResult = { price: undefined };
    if (!isUkToNigeriaShipment) {
      pricing = calculateOrderPricing({
        pickup,
        dropoff,
        serviceType: finalServiceType,
        packageSize,
        weightKg,
        packageDescription: parsed.data.packageDescription,
        shippingSpeed,
      });
    }

    if (finalServiceType === "interstate" && pricing.price === undefined) {
      return NextResponse.json(
        { error: "Select a destination state from the available interstate rate list." },
        { status: 400 }
      );
    }
    if (
      parsed.data.paymentMethod !== "bank_transfer" &&
      pricing.price === undefined
    ) {
      return NextResponse.json(
        { error: "Online payment is available after a delivery price has been confirmed." },
        { status: 400 }
      );
    }
    if (parsed.data.discountCode && pricing.price === undefined) {
      return NextResponse.json(
        { error: "Discount codes can only be used when the delivery price is confirmed." },
        { status: 400 }
      );
    }

    // Interstate orders are tracked manually by the admin at every stage,
    // so no automatic ETA is calculated or stored for them.
    const eta =
      isUkToNigeriaShipment ||
      NO_AUTO_ETA_TYPES.has(finalServiceType) ||
      distanceKm === undefined
      ? undefined
      : new Date(Date.now() + estimateTransitDurationMs(distanceKm, finalServiceType));

    const discountCode = parsed.data.discountCode?.toUpperCase();
    const discountBasePrice = pricing.price;
    const orderData = {
      ...parsed.data,
      trackingNumber,
      isInternational,
      serviceType: finalServiceType,
      customer: auth.userId,
      status: isUkToNigeriaShipment ? "shipment_created" : "pending",
      statusHistory: [
        {
          status: isUkToNigeriaShipment ? "shipment_created" : "pending",
          at: new Date(),
        },
      ],
      price: pricing.price,
      eta,
    };

    let order: IOrder | null = null;
    if (discountCode && discountBasePrice !== undefined) {
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const now = new Date();
          const promotion = await PromotionCode.findOneAndUpdate(
            {
              code: discountCode,
              isActive: true,
              $and: [
                {
                  $or: [
                    { expiresAt: { $exists: false } },
                    { expiresAt: null },
                    { expiresAt: { $gt: now } },
                  ],
                },
                {
                  $or: [
                    { maxUses: { $exists: false } },
                    { maxUses: null },
                    { $expr: { $lt: ["$usageCount", "$maxUses"] } },
                  ],
                },
              ],
            },
            { $inc: { usageCount: 1 } },
            { returnDocument: "after", session }
          );
          if (!promotion) {
            throw new InvalidPromotionCodeError(
              "This discount code is invalid, inactive, expired, or fully redeemed."
            );
          }

          const discountAmountNaira = calculateDiscountAmount(
            discountBasePrice,
            promotion.discountType,
            promotion.discountValue
          );
          const finalPrice = discountBasePrice - discountAmountNaira;
          const [createdOrder] = await Order.create(
            [
              {
                ...orderData,
                discountCode: promotion.code,
                originalPrice: discountBasePrice,
                discountAmountNaira,
                price: finalPrice,
                paymentStatus: finalPrice === 0 ? "paid" : "pending",
              },
            ],
            { session }
          );
          order = createdOrder;
        });
      } catch (error) {
        if (error instanceof InvalidPromotionCodeError) {
          return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
      } finally {
        await session.endSession();
      }
    } else {
      order = await Order.create(orderData);
    }
    if (!order) {
      throw new Error("Order creation did not return an order.");
    }

    const populated = await Order.findById(order._id)
      .populate("customer", "name phone email")
      .lean();

    serverBroadcast(ADMIN_NOTIFICATIONS_CHANNEL, "new-order", populated);

    const confirmationEmails = [
      populated?.senderEmail ?? populated?.customer?.email,
      populated?.recipientEmail,
    ].filter((email): email is string => Boolean(email));
    if (confirmationEmails.length > 0) {
      try {
        const orderEmail = getOrderCreatedEmail(
          populated?.customer?.name ?? "Customer",
          populated?.trackingNumber ?? trackingNumber,
          populated?.eta
            ? new Date(populated.eta).toLocaleString()
            : undefined
        );
        await Promise.all(
          [...new Set(confirmationEmails)].map((to) =>
            sendMail({
              to,
              subject: orderEmail.subject,
              html: orderEmail.html,
            })
          )
        );
      } catch (mailError) {
        console.error("Order confirmation email failed:", mailError);
      }
    }

    if (finalServiceType === "local") {
      const customerPhone =
        normalizePhoneNumber(populated?.customer?.phone) ||
        normalizePhoneNumber(parsed.data.recipientPhone, parsed.data.recipientPhoneCode);

      if (customerPhone) {
        const trackingUrl = getTrackingUrl(
          req,
          populated?.trackingNumber || trackingNumber
        );

        const smsBody =
          `Hello ${populated?.customer?.name || "Customer"}, your local order has been created successfully.\n\n` +
          `Tracking Number: ${populated?.trackingNumber || trackingNumber}\n\n` +
          `Track your shipment here:\n${trackingUrl}`;

        try {
          await sendSms(customerPhone, smsBody);
        } catch (smsError) {
          console.error("Local order SMS notification failed:", smsError);
        }
      }
    }

    // Notify every admin by email that a new order needs review, so they
    // know to log in and confirm/assign a driver — separate from the
    // realtime dashboard bell notification above.
    try {
      const admins = await User.find({ role: "admin" }).select("email name").lean();
      const adminEmail = getAdminNewOrderEmail({
        trackingNumber: populated?.trackingNumber || trackingNumber,
        customerName: populated?.customer?.name || "Unknown customer",
        serviceType: finalServiceType,
        pickupCity: pickup.city,
        dropoffCity: dropoff.city,
      });
      await Promise.all(
        admins
          .filter((a) => a.email)
          .map((a) =>
            sendMail({
              to: a.email,
              subject: adminEmail.subject,
              html: adminEmail.html,
            }).catch((err) =>
              console.error(`Admin notification email to ${a.email} failed:`, err)
            )
          )
      );
    } catch (adminMailError) {
      console.error("Admin notification email lookup/send failed:", adminMailError);
    }

    return NextResponse.json({ order: populated }, { status: 201 });
  } catch (error) {
    console.error("Order creation failed", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Something went wrong while creating the order",
      },
      { status: 500 }
    );
  }
}