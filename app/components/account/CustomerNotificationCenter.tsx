"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  CreditCard,
  Gift,
  Image as ImageIcon,
  MessageSquareText,
  Package,
  Wallet,
} from "lucide-react";

type CustomerNotification = {
  id: string;
  type: "wallet" | "shipment" | "photo" | "payment" | "referral" | "concern";
  title: string;
  message: string;
  createdAt: string;
  href: string;
  read: boolean;
};

const NOTIFICATION_ICONS = {
  wallet: Wallet,
  shipment: Package,
  photo: ImageIcon,
  payment: CreditCard,
  referral: Gift,
  concern: MessageSquareText,
};

const CUSTOMER_PANEL_BY_NOTIFICATION_TYPE: Partial<
  Record<CustomerNotification["type"], "wallet" | "referrals" | "concerns">
> = {
  wallet: "wallet",
  referral: "referrals",
  concern: "concerns",
} as const;

export default function CustomerNotificationCenter() {
  const router = useRouter();
  const [notifications, setNotifications] = useState<CustomerNotification[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    const loadNotifications = async () => {
      try {
        const response = await fetch("/api/customer/notifications", {
          cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok) {
          throw new Error(body.error || "Could not load notifications.");
        }
        if (active) {
          setNotifications(body.notifications);
          setError("");
        }
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load notifications."
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void loadNotifications();
    const interval = window.setInterval(loadNotifications, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const unreadCount = notifications.filter((notification) => !notification.read).length;

  async function openNotification(notification: CustomerNotification) {
    if (!notification.read) {
      try {
        const response = await fetch("/api/customer/notifications", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notificationId: notification.id }),
        });
        const body = await response.json();
        if (!response.ok) {
          throw new Error(body.error || "Could not update notification status.");
        }
        setNotifications((current) =>
          current.map((item) =>
            item.id === notification.id ? { ...item, read: true } : item
          )
        );
        setError("");
      } catch (markError) {
        setError(
          markError instanceof Error
            ? markError.message
            : "Could not update notification status."
        );
      }
    }

    setOpen(false);
    const panel = CUSTOMER_PANEL_BY_NOTIFICATION_TYPE[notification.type];
    if (panel) {
      window.dispatchEvent(
        new CustomEvent("citybike:customer-panel", { detail: panel })
      );
      return;
    }
    router.push(notification.href);
  }

  return (
    <div className="relative">
      <button
        type="button"
        aria-label={
          unreadCount
            ? `Notifications, ${unreadCount} unread`
            : "Notifications"
        }
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="relative inline-flex h-10 w-10 items-center justify-center rounded-full border border-neutral-300 bg-white text-neutral-700 hover:bg-neutral-50"
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex min-h-5 min-w-5 items-center justify-center rounded-full bg-orange-600 px-1 text-[10px] font-bold text-white">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <section
          aria-label="Notifications"
          className="absolute right-0 z-50 mt-2 w-[min(90vw,24rem)] overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl"
        >
          <div className="flex items-center justify-between border-b border-neutral-100 px-4 py-3">
            <h2 className="font-semibold text-neutral-900">Notifications</h2>
            <span className="text-xs text-neutral-500">
              {unreadCount ? `${unreadCount} unread` : "All caught up"}
            </span>
          </div>
          {error && (
            <p className="border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-700" role="alert">
              {error}
            </p>
          )}
          {loading ? (
            <p className="p-4 text-sm text-neutral-500">Loading notifications…</p>
          ) : notifications.length === 0 ? (
            <p className="p-4 text-sm text-neutral-500">
              You&apos;re all caught up. New order, wallet, and account updates will appear here.
            </p>
          ) : (
            <ul className="max-h-[65vh] overflow-y-auto">
              {notifications.map((notification) => {
                const Icon = NOTIFICATION_ICONS[notification.type];
                return (
                  <li key={notification.id}>
                    <button
                      type="button"
                      onClick={() => void openNotification(notification)}
                      className={`flex w-full items-start gap-3 border-b border-neutral-100 px-4 py-3 text-left transition hover:bg-orange-50 ${
                        notification.read ? "bg-white" : "bg-orange-50/60"
                      }`}
                    >
                      <span className="mt-0.5 rounded-full bg-white p-2 text-orange-600 shadow-sm">
                        <Icon className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="text-sm font-semibold text-neutral-900">
                            {notification.title}
                          </span>
                          {!notification.read && (
                            <span className="h-2 w-2 shrink-0 rounded-full bg-orange-600" />
                          )}
                        </span>
                        <span className="mt-0.5 block text-xs text-neutral-600">
                          {notification.message}
                        </span>
                        <time className="mt-1 block text-[11px] text-neutral-400">
                          {new Date(notification.createdAt).toLocaleString("en-NG")}
                        </time>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
