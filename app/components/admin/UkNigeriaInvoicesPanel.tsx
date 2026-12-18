"use client";

import { useCallback, useEffect, useState } from "react";

type UkNigeriaOrder = {
  _id: string;
  trackingNumber: string;
  status: string;
  paymentStatus: string;
  ukToNigeriaCategories: {
    generalGoodsWeightKg: number;
    phoneCount: number;
    laptopCount: number;
    ipadCount: number;
  };
  ukToNigeriaInvoice?: {
    totalGbp: number;
    exchangeRateNgnPerGbp: number;
    amountNaira: number;
    issuedAt: string;
  };
};

function describeCategories(categories: UkNigeriaOrder["ukToNigeriaCategories"]) {
  return [
    categories.generalGoodsWeightKg > 0
      ? `General goods: ${categories.generalGoodsWeightKg} kg`
      : "",
    categories.phoneCount > 0 ? `Phones: ${categories.phoneCount}` : "",
    categories.laptopCount > 0 ? `Laptops: ${categories.laptopCount}` : "",
    categories.ipadCount > 0 ? `iPads: ${categories.ipadCount}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export default function UkNigeriaInvoicesPanel() {
  const [orders, setOrders] = useState<UkNigeriaOrder[]>([]);
  const [rates, setRates] = useState<Record<string, string>>({});
  const [busyOrderId, setBusyOrderId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/orders", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || "Could not load UK-to-Nigeria shipments.");
      }
      setOrders(
        body.orders.filter(
          (order: UkNigeriaOrder) => Boolean(order.ukToNigeriaCategories)
        )
      );
      setError("");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load UK-to-Nigeria shipments."
      );
    }
  }, []);

  useEffect(() => {
    // Fetch registered shipments for the admin invoice queue.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function createInvoice(order: UkNigeriaOrder) {
    const exchangeRateNgnPerGbp = Number(rates[order._id]);
    if (!Number.isFinite(exchangeRateNgnPerGbp) || exchangeRateNgnPerGbp <= 0) {
      setError("Enter a valid current GBP-to-Naira exchange rate.");
      return;
    }

    setBusyOrderId(order._id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/orders/${order._id}/invoice`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ exchangeRateNgnPerGbp }),
      });
      const body = await response.json();
      if (!response.ok) {
        if (body.invoice) await refresh();
        throw new Error(body.error || "Could not create the invoice.");
      }
      setNotice(`Invoice created and emailed for #${order.trackingNumber}.`);
      await refresh();
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not create the invoice."
      );
    } finally {
      setBusyOrderId("");
    }
  }

  return (
    <details className="mt-4 rounded-xl border border-neutral-200 bg-white shadow-sm">
      <summary className="cursor-pointer px-4 py-3 font-semibold text-neutral-900">
        UK-to-Nigeria shipment invoices
      </summary>
      <div className="border-t border-neutral-100 p-4">
        {error && <p className="mb-3 text-sm text-red-600" role="alert">{error}</p>}
        {notice && <p className="mb-3 text-sm text-green-700" role="status">{notice}</p>}
        {orders.length === 0 ? (
          <p className="text-sm text-neutral-500">No UK-to-Nigeria shipments are registered yet.</p>
        ) : (
          <ul className="space-y-3">
            {orders.map((order) => (
              <li key={order._id} className="rounded-lg border border-neutral-200 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-neutral-900">
                      #{order.trackingNumber}
                    </p>
                    <p className="mt-1 text-sm text-neutral-600">
                      {describeCategories(order.ukToNigeriaCategories)}
                    </p>
                  </div>
                  <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium capitalize text-neutral-700">
                    {order.status.replace(/_/g, " ")}
                  </span>
                </div>

                {order.ukToNigeriaInvoice && (
                  <p className="mt-2 text-sm text-neutral-700">
                    Invoice: £{order.ukToNigeriaInvoice.totalGbp.toFixed(2)} at
                    {" "}₦{order.ukToNigeriaInvoice.exchangeRateNgnPerGbp.toLocaleString("en-NG")}/£
                    {" "}· <strong>₦{order.ukToNigeriaInvoice.amountNaira.toLocaleString("en-NG")}</strong>
                    {" "}· payment {order.paymentStatus}
                  </p>
                )}

                {order.status === "landed" && order.paymentStatus !== "paid" ? (
                  <div className="mt-3 flex flex-wrap items-end gap-2">
                    <label className="text-sm font-medium text-neutral-700">
                      Current GBP → NGN rate
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={
                          rates[order._id] ??
                          String(order.ukToNigeriaInvoice?.exchangeRateNgnPerGbp ?? "")
                        }
                        onChange={(event) =>
                          setRates((current) => ({
                            ...current,
                            [order._id]: event.target.value,
                          }))
                        }
                        className="mt-1 block w-48 rounded-md border border-neutral-300 px-3 py-2"
                      />
                    </label>
                    <button
                      type="button"
                      disabled={busyOrderId === order._id}
                      onClick={() => void createInvoice(order)}
                      className="rounded-md bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-60"
                    >
                      {busyOrderId === order._id
                        ? "Sending..."
                        : order.ukToNigeriaInvoice
                          ? "Update & resend invoice"
                          : "Generate & send invoice"}
                    </button>
                  </div>
                ) : (
                  !order.ukToNigeriaInvoice && (
                    <p className="mt-2 text-xs text-neutral-500">
                      Generate the invoice after the shipment is marked as arrived in Lagos.
                    </p>
                  )
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
