"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Bell, X } from "lucide-react";

type TrackingReminder = {
  _id: string;
  trackingNumber: string;
  status: string;
  lastUpdatedAt: string;
  lastTrackingReminderAt: string | null;
  customerName: string;
};

function reminderKey(order: TrackingReminder) {
  return `${order._id}:${order.lastTrackingReminderAt ?? "initial"}`;
}

export default function TrackingRemindersPopup() {
  const [orders, setOrders] = useState<TrackingReminder[]>([]);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadReminders = async () => {
      try {
        const response = await fetch("/api/admin/tracking-reminders", {
          cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load tracking reminders.");
        if (active) {
          setOrders(body.orders);
          setError("");
        }
      } catch (loadError) {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : "Could not load tracking reminders.");
        }
      }
    };

    // Fetching here synchronizes the popup with the admin reminder API.
    void loadReminders();
    const interval = window.setInterval(loadReminders, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const visibleOrders = orders.filter(
    (order) => !dismissed.includes(reminderKey(order))
  );

  if (!visibleOrders.length && !error) return null;

  return (
    <aside
      className="fixed bottom-4 right-4 z-50 w-[min(24rem,calc(100vw-2rem))] rounded-xl border border-orange-200 bg-white p-4 shadow-xl"
      role={error ? "alert" : "status"}
      aria-live={error ? "assertive" : "polite"}
    >
      <div className="flex items-start gap-3">
        <Bell className="mt-0.5 h-5 w-5 shrink-0 text-orange-600" />
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold text-neutral-900">
            {error ? "Tracking reminders unavailable" : `${visibleOrders.length} order${visibleOrders.length === 1 ? "" : "s"} need a tracking update`}
          </h2>
          {error ? (
            <p className="mt-1 text-sm text-red-600">{error}</p>
          ) : (
            <ul className="mt-2 max-h-64 space-y-2 overflow-y-auto">
              {visibleOrders.slice(0, 8).map((order) => (
                <li key={reminderKey(order)} className="flex items-start justify-between gap-2 rounded-lg bg-orange-50 p-2">
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-neutral-800">#{order.trackingNumber}</p>
                    <p className="truncate text-xs text-neutral-600">
                      {order.customerName} · {order.status.replace(/_/g, " ")}
                    </p>
                    <p className="text-xs text-neutral-500">
                      Last update {new Date(order.lastUpdatedAt).toLocaleString("en-NG", { timeZone: "Africa/Lagos" })}
                    </p>
                    <Link
                      href={`/orders/${order._id}`}
                      className="mt-1 text-xs font-semibold text-orange-700 underline"
                    >
                      Find order
                    </Link>
                  </div>
                  <button
                    type="button"
                    aria-label={`Dismiss reminder for ${order.trackingNumber}`}
                    onClick={() => setDismissed((values) => [...values, reminderKey(order)])}
                    className="rounded p-1 text-neutral-500 hover:bg-orange-100"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </aside>
  );
}
