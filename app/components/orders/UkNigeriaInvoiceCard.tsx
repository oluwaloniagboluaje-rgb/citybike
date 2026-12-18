"use client";

import { useState } from "react";
import type { OrderClient } from "@/types";

export default function UkNigeriaInvoiceCard({
  order,
  canPay,
}: {
  order: OrderClient;
  canPay: boolean;
}) {
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState("");
  const invoice = order.ukToNigeriaInvoice;
  if (!invoice) return null;

  async function payInvoice() {
    setPaying(true);
    setError("");
    try {
      const response = await fetch(`/api/orders/${order._id}/paystack`, {
        method: "POST",
      });
      const body = await response.json();
      if (!response.ok || !body.authorizationUrl) {
        throw new Error(body.error || "Could not start invoice payment.");
      }
      window.location.assign(body.authorizationUrl);
    } catch (paymentError) {
      setError(
        paymentError instanceof Error
          ? paymentError.message
          : "Could not start invoice payment."
      );
    } finally {
      setPaying(false);
    }
  }

  return (
    <section className="mt-5 rounded-xl border border-orange-200 bg-orange-50 p-4">
      <h2 className="font-semibold text-orange-950">UK-to-Nigeria final invoice</h2>
      <dl className="mt-3 grid gap-2 text-sm text-neutral-700 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-neutral-500">General goods shipping</dt>
          <dd className="font-medium">
            ₦{(
              (invoice.generalGoodsNaira ?? 0) +
              (invoice.handlingFeeNaira ?? 0)
            ).toLocaleString("en-NG")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Exchange rate</dt>
          <dd className="font-medium">
            ₦{invoice.exchangeRateNgnPerGbp.toLocaleString("en-NG")} per £1
          </dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Amount due</dt>
          <dd className="text-lg font-bold text-neutral-900">
            ₦{invoice.amountNaira.toLocaleString("en-NG")}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-neutral-500">Payment status</dt>
          <dd className="font-medium capitalize">{order.paymentStatus}</dd>
        </div>
      </dl>
      {order.paymentStatus === "paid" ? (
        <p className="mt-3 text-sm font-medium text-green-700">
          This invoice has been paid.
        </p>
      ) : canPay ? (
        <>
          <button
            type="button"
            disabled={paying}
            onClick={() => void payInvoice()}
            className="mt-4 rounded-lg bg-orange-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-60"
          >
            {paying ? "Opening secure payment..." : "Pay invoice"}
          </button>
          {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
        </>
      ) : (
        <p className="mt-3 text-sm text-neutral-600">
          The customer can pay this invoice from this order page.
        </p>
      )}
    </section>
  );
}
