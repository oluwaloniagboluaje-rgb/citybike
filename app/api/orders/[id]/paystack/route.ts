import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/libs/mongodb";
import { getUserFromRequest } from "@/libs/auth";
import { initializePaystackTransaction, PaystackConfigurationError } from "@/libs/paystack";
import Order from "@/models/order";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = getUserFromRequest(req);
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (auth.role !== "customer") {
    return NextResponse.json({ error: "Only customers can pay for deliveries." }, { status: 403 });
  }

  await connectDB();
  const { id } = await params;
  const order = await Order.findOne({
    _id: id,
    customer: auth.userId,
    paymentMethod: "paystack",
    paymentStatus: { $in: ["pending", "failed", "abandoned"] },
  })
    .populate("customer", "email")
    .lean();
  if (!order) {
    return NextResponse.json({ error: "Payable order was not found." }, { status: 404 });
  }
  if (
    typeof order.price !== "number" ||
    !Number.isSafeInteger(order.price) ||
    order.price <= 0
  ) {
    return NextResponse.json(
      { error: "This order does not have a payable price." },
      { status: 409 }
    );
  }

  const email =
    order.senderEmail ||
    (order.customer && typeof order.customer === "object" && "email" in order.customer
      ? order.customer.email
      : "");
  if (!email) {
    return NextResponse.json({ error: "A sender email is required for Paystack." }, { status: 400 });
  }
  const reference = `order_${randomUUID().replace(/-/g, "")}`;
  const amountKobo = order.price * 100;
  if (!Number.isSafeInteger(amountKobo)) {
    return NextResponse.json({ error: "The order amount is invalid." }, { status: 409 });
  }

  const referenceUpdate = await Order.updateOne(
    { _id: order._id, customer: auth.userId, paymentStatus: { $in: ["pending", "failed", "abandoned"] } },
    { $set: { paymentReference: reference } }
  );
  if (referenceUpdate.modifiedCount !== 1) {
    return NextResponse.json(
      { error: "This order is no longer available for payment." },
      { status: 409 }
    );
  }
  try {
    const initialized = await initializePaystackTransaction({
      email,
      amountKobo,
      reference,
      callbackUrl: new URL(
        `/dashboard/customer?payment=verify&orderId=${order._id}`,
        req.nextUrl.origin
      ).toString(),
      metadata: {
        type: "order_payment",
        userId: auth.userId,
        orderId: order._id.toString(),
      },
    });
    return NextResponse.json({
      authorizationUrl: initialized.authorization_url,
      reference: initialized.reference,
    });
  } catch (error) {
    await Order.updateOne(
      { _id: order._id, paymentReference: reference },
      { $unset: { paymentReference: 1 } }
    );
    if (error instanceof PaystackConfigurationError) {
      return NextResponse.json({ error: error.message }, { status: 503 });
    }
    console.error("Could not initialize Paystack order payment", error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not start Paystack payment." },
      { status: 502 }
    );
  }
}
