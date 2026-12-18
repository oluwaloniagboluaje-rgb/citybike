import mongoose from "mongoose";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getUserFromRequest } from "@/libs/auth";
import { connectDB } from "@/libs/mongodb";
import { calculateUkToNigeriaInvoice } from "@/libs/ukNigeriaInvoice";
import { getUkToNigeriaInvoiceEmail, sendMail } from "@/libs/mailer";
import Order from "@/models/order";
import User from "@/models/User";

const invoiceSchema = z.object({
  exchangeRateNgnPerGbp: z.number().positive().max(10000000),
});

export async function POST(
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

  const parsed = invoiceSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid exchange rate." },
      { status: 400 }
    );
  }

  await connectDB();
  const { id } = await params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return NextResponse.json({ error: "Invalid order ID." }, { status: 400 });
  }

  const order = await Order.findById(id);
  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }
  if (
    order.serviceType !== "international" ||
    order.pickup.country.trim().toLowerCase() !== "united kingdom" ||
    order.dropoff.country.trim().toLowerCase() !== "nigeria" ||
    !order.ukToNigeriaCategories
  ) {
    return NextResponse.json(
      { error: "This order is not a registered UK-to-Nigeria shipment." },
      { status: 409 }
    );
  }
  if (order.status !== "landed") {
    return NextResponse.json(
      { error: "The invoice can be generated after the shipment is marked as arrived in Lagos." },
      { status: 409 }
    );
  }
  if (order.paymentStatus === "paid") {
    return NextResponse.json(
      { error: "This shipment invoice has already been paid." },
      { status: 409 }
    );
  }

  const customer = order.customer
    ? await User.findById(order.customer).select("name email").lean()
    : null;
  const email = order.senderEmail || customer?.email;
  if (!email) {
    return NextResponse.json(
      { error: "A customer email is required to send the invoice." },
      { status: 409 }
    );
  }

  const invoice = calculateUkToNigeriaInvoice(
    order.ukToNigeriaCategories,
    parsed.data.exchangeRateNgnPerGbp
  );
  order.ukToNigeriaInvoice = invoice;
  order.price = invoice.amountNaira;
  order.paymentMethod = "paystack";
  order.paymentStatus = "pending";
  await order.save();

  const paymentUrl = new URL(`/orders/${order._id}`, req.nextUrl.origin).toString();
  const emailContent = getUkToNigeriaInvoiceEmail({
    customerName: customer?.name || "Customer",
    trackingNumber: order.trackingNumber,
    totalGbp: invoice.totalGbp,
    exchangeRateNgnPerGbp: invoice.exchangeRateNgnPerGbp,
    amountNaira: invoice.amountNaira,
    paymentUrl,
  });

  try {
    await sendMail({
      to: email,
      subject: emailContent.subject,
      html: emailContent.html,
      text: emailContent.text,
    });
  } catch (error) {
    console.error("UK-to-Nigeria invoice email failed:", error);
    return NextResponse.json(
      {
        error: "Invoice saved, but the customer email could not be sent. Please retry notification.",
        invoice,
      },
      { status: 502 }
    );
  }

  return NextResponse.json({ invoice, message: "Invoice created and customer notified." });
}
