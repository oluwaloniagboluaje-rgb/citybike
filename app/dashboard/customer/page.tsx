"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/context/AuthContext";
import {
  OrderClient,
  ServiceType,
  ShippingSpeed,
  SERVICE_TYPE_LABELS,
  COUNTRY_OPTIONS,
} from "@/types";
import StatusBadge from "@/components/ui/statusbadge";
import {
  Home,
  Plus,
  MapPin,
  MessageCircle,
  Package,
  PackageSearch,
  PackageCheck,
  Truck,
  Plane,
  Boxes,
  UserCircle2,
} from "lucide-react";
import { uploadPaymentProof } from "@/libs/uploadPaymentProof";
import { geocodeAddressOptional } from "@/libs/geocode";
import {
  INTERSTATE_DELIVERY_DESTINATIONS,
} from "@/libs/pricing";

// Company WhatsApp line.
const WHATSAPP_NUMBER = "2349152661473";

/**
 * Local deliveries are still priced and arranged through WhatsApp.
 */
const WHATSAPP_PRICED_TYPES = new Set<ServiceType>([
  "local",
]);

/**
 * Completed shipment statuses.
 */
const COMPLETED_STATUSES = new Set([
  "delivered",
  "delivery_confirmed",
  "delivered_by_courier",
]);

function getDashboardDateLabel() {
  return new Intl.DateTimeFormat("en-NG", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "Africa/Lagos",
  }).format(new Date());
}

/**
 * ---------------------------------------------------------
 * WHATSAPP
 * ---------------------------------------------------------
 */
function whatsappLink(trackingNumber?: string) {
  const trackingUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/track${
          trackingNumber
            ? `?number=${encodeURIComponent(trackingNumber)}`
            : ""
        }`
      : "";

  const message = trackingNumber
    ? `Hi CityBike Logistics, I just placed an order. Tracking number: #${trackingNumber}. Track it here: ${trackingUrl}. Please let me know how much to pay for this delivery.`
    : `Hi CityBike Logistics, I would like to make an enquiry about your delivery services.`;

  return `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
    message
  )}`;
}

/**
 * ---------------------------------------------------------
 * SERVICE LABELS
 * ---------------------------------------------------------
 *
 * International Cargo and DHL Express are intentionally
 * separate everywhere in the customer dashboard.
 */
function getServiceLabel(serviceType: ServiceType) {
  switch (serviceType) {
    case "local":
      return "Local Delivery";

    case "interstate":
      return "Interstate Delivery";

    case "international":
      return "International Cargo";

    case "dhl_express":
      return "DHL Express";

    case "ecommerce":
      return "E-commerce Fulfillment";

    case "errand":
      return "Personal / Business Errand";

    case "corporate":
      return "Corporate Logistics";

    default:
      return SERVICE_TYPE_LABELS[serviceType];
  }
}

/**
 * ---------------------------------------------------------
 * SERVICE BADGE
 * ---------------------------------------------------------
 *
 * International Cargo = orange
 * DHL Express = red
 */
function getServiceBadge(serviceType: ServiceType) {
  switch (serviceType) {
    case "local":
      return "bg-blue-50 text-blue-700 border-blue-200";

    case "interstate":
      return "bg-purple-50 text-purple-700 border-purple-200";

    case "international":
      return "bg-orange-50 text-orange-700 border-orange-200";

    case "dhl_express":
      return "bg-red-50 text-red-700 border-red-200";

    case "ecommerce":
      return "bg-cyan-50 text-cyan-700 border-cyan-200";

    case "errand":
      return "bg-emerald-50 text-emerald-700 border-emerald-200";

    case "corporate":
      return "bg-indigo-50 text-indigo-700 border-indigo-200";

    default:
      return "bg-neutral-50 text-neutral-700 border-neutral-200";
  }
}

/**
 * ---------------------------------------------------------
 * TRACKING TYPE
 * ---------------------------------------------------------
 *
 * IMPORTANT:
 *
 * We do NOT use a generic "international" tracking type.
 *
 * International Cargo and DHL Express have their own
 * tracking identity.
 */
function getTrackingType(serviceType: ServiceType) {
  switch (serviceType) {
    case "international":
      return "international_cargo";

    case "dhl_express":
      return "dhl_express";

    default:
      return "standard";
  }
}

/**
 * Human-readable tracking title.
 */
function getTrackingTitle(serviceType: ServiceType) {
  switch (getTrackingType(serviceType)) {
    case "international_cargo":
      return "International Cargo Tracking";

    case "dhl_express":
      return "DHL Express Tracking";

    default:
      return "Delivery Tracking";
  }
}

/**
 * Tracking badge shown on the customer dashboard.
 *
 * These are deliberately different.
 */
function TrackingTypeBadge({
  serviceType,
}: {
  serviceType: ServiceType;
}) {
  const trackingType = getTrackingType(serviceType);

  if (trackingType === "international_cargo") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
        <Boxes className="h-3 w-3" />
        Cargo Tracking
      </span>
    );
  }

  if (trackingType === "dhl_express") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">
        <Plane className="h-3 w-3" />
        DHL Express Tracking
      </span>
    );
  }

  return null;
}

/**
 * ---------------------------------------------------------
 * COMPLETED
 * ---------------------------------------------------------
 */
function isCompletedOrder(order: OrderClient) {
  return COMPLETED_STATUSES.has(order.status);
}

/**
 * ---------------------------------------------------------
 * MAIN CUSTOMER DASHBOARD
 * ---------------------------------------------------------
 */
export default function CustomerDashboard() {
  const { user, loading } = useAuth();
  const router = useRouter();

  const [orders, setOrders] = useState<OrderClient[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [paymentNotice, setPaymentNotice] = useState("");
  const paymentCallbackHandled = useRef(false);
  const [shipmentView, setShipmentView] = useState<"active" | "past">("active");
  const [showAllShipments, setShowAllShipments] = useState(false);

  useEffect(() => {
    if (!loading && (!user || user.role !== "customer")) {
      router.push("/login");
    }
  }, [user, loading, router]);

  const fetchOrders = useCallback(async () => {
    try {
      const res = await fetch("/api/orders");

      if (res.ok) {
        const data = await res.json();
        setOrders(data.orders);
      }
    } catch (error) {
      console.error("Failed to fetch orders:", error);
    }
  }, []);

  useEffect(() => {
    if (user) {
      // Fetching here synchronizes the dashboard with its server data.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      fetchOrders();
    }
  }, [user, fetchOrders]);

  useEffect(() => {
    if (!user || paymentCallbackHandled.current) return;
    const query = new URLSearchParams(window.location.search);
    const reference = query.get("reference") || query.get("trxref");
    const orderId = query.get("orderId");
    const isWalletCallback = query.get("wallet") === "verify";
    if ((!isWalletCallback && query.get("payment") !== "verify") || !reference) return;

    paymentCallbackHandled.current = true;
    const verify = async () => {
      try {
        const response = isWalletCallback
          ? await fetch("/api/wallet/verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ reference }),
            })
          : orderId
            ? await fetch(`/api/orders/${orderId}/paystack-verify`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reference }),
              })
            : null;
        if (!response) throw new Error("Missing order information for payment verification.");
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Payment could not be verified.");
        setPaymentNotice("Payment confirmed successfully.");
        await fetchOrders();
      } catch (verificationError) {
        setPaymentNotice(
          verificationError instanceof Error
            ? verificationError.message
            : "Payment could not be verified."
        );
      } finally {
        router.replace("/dashboard/customer");
      }
    };
    void verify();
  }, [user, fetchOrders, router]);

  /**
   * Active orders.
   */
  const activeOrders = useMemo(
    () => orders.filter((order) => !isCompletedOrder(order)),
    [orders]
  );

  /**
   * Completed orders.
   */
  const completedOrders = useMemo(
    () => orders.filter((order) => isCompletedOrder(order)),
    [orders]
  );

  const pendingOrders = useMemo(
    () => orders.filter((order) => order.status === "pending"),
    [orders]
  );

  if (loading || !user) {
    return null;
  }

  const selectedShipments =
    shipmentView === "active" ? activeOrders : completedOrders;
  const visibleShipments = showAllShipments
    ? selectedShipments
    : selectedShipments.slice(0, 3);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:py-8">
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-orange-700">
            {getDashboardDateLabel()}
          </p>
          <h1 className="mt-2 text-2xl font-bold text-neutral-900 sm:text-3xl">
            Welcome back, {user.name}
          </h1>
          <p className="mt-1 text-sm text-neutral-500">
            Manage and track your deliveries
          </p>
        </div>
        <button
          onClick={() => setShowForm((s) => !s)}
          className="hidden items-center gap-1.5 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 md:flex"
        >
          <Plus className="h-4 w-4" />
          New Order
        </button>
      </header>

      {/* NEW ORDER FORM */}
      {showForm && (
        <NewOrderForm
          initialSenderEmail={user?.email ?? ""}
          onCreated={() => {
            setShowForm(false);
            fetchOrders();
          }}
        />
      )}

      {paymentNotice && (
        <p className="mt-3 rounded-lg bg-orange-50 p-3 text-sm text-orange-800" role="status">
          {paymentNotice}
        </p>
      )}

      <section
        aria-label="Shipment summary"
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4"
      >
        <article className="rounded-3xl bg-neutral-900 p-4 text-white shadow-sm sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-400">
            Active shipments
          </p>
          <p className="mt-3 text-4xl font-bold">
            {String(activeOrders.length).padStart(2, "0")}
          </p>
          <p className="mt-1 text-sm text-orange-300">Currently in progress</p>
        </article>
        <article className="rounded-3xl border border-neutral-200 bg-white p-4 text-neutral-900 shadow-sm sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-neutral-500">
            Pending shipments
          </p>
          <p className="mt-3 text-4xl font-bold">
            {String(pendingOrders.length).padStart(2, "0")}
          </p>
          <p className="mt-1 text-sm text-neutral-500">Awaiting processing</p>
        </article>
        <article className="rounded-3xl bg-orange-500 p-4 text-neutral-950 shadow-sm sm:p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-orange-950/75">
            Completed shipments
          </p>
          <p className="mt-3 text-4xl font-bold">
            {String(completedOrders.length).padStart(2, "0")}
          </p>
          <p className="mt-1 text-sm text-orange-950/80">Delivered shipments</p>
        </article>
      </section>

      <section id="active-deliveries" className="mt-7 scroll-mt-24">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {shipmentView === "active" ? (
              <Truck className="h-5 w-5 text-orange-600" />
            ) : (
              <PackageCheck className="h-5 w-5 text-green-600" />
            )}
            <h2 className="font-semibold text-neutral-900">
              {shipmentView === "active" ? "Active Shipments" : "Past Shipments"}
            </h2>
          </div>
          {selectedShipments.length > 3 && (
            <button
              type="button"
              onClick={() => setShowAllShipments((showAll) => !showAll)}
              className="shrink-0 text-sm font-semibold text-orange-700 hover:text-orange-800"
            >
              {showAllShipments ? "Show less" : "View all"}
            </button>
          )}
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2 rounded-xl bg-neutral-100 p-1">
          <button
            type="button"
            aria-pressed={shipmentView === "active"}
            onClick={() => {
              setShipmentView("active");
              setShowAllShipments(false);
            }}
            className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
              shipmentView === "active"
                ? "bg-white text-neutral-900 shadow-sm"
                : "text-neutral-500 hover:text-neutral-800"
            }`}
          >
            Active shipments
          </button>
          <button
            type="button"
            aria-pressed={shipmentView === "past"}
            onClick={() => {
              setShipmentView("past");
              setShowAllShipments(false);
            }}
            className={`rounded-lg px-3 py-2 text-sm font-medium transition ${
              shipmentView === "past"
                ? "bg-white text-neutral-900 shadow-sm"
                : "text-neutral-500 hover:text-neutral-800"
            }`}
          >
            Past shipments
          </button>
        </div>

        {selectedShipments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-neutral-300 bg-white p-8 text-center text-sm text-neutral-500">
            {shipmentView === "active"
              ? "No active shipments yet. Create your first delivery request."
              : "No past shipments yet."}
          </p>
        ) : (
          <div className="space-y-3">
            {visibleShipments.map((order) => (
              <OrderCard
                key={order._id}
                order={order}
                customerName={user.name}
                completed={shipmentView === "past"}
              />
            ))}
          </div>
        )}
      </section>

      <nav
        aria-label="Customer dashboard navigation"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-neutral-200 bg-white/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-8px_24px_rgba(0,0,0,0.08)] backdrop-blur md:hidden"
      >
        <div className="mx-auto grid max-w-lg grid-cols-5 items-end px-2 pt-2">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex flex-col items-center gap-1 py-1 text-orange-700"
          >
            <Home className="h-5 w-5" />
            <span className="text-[11px] font-medium">Home</span>
          </button>
          <button
            type="button"
            onClick={() =>
              document
                .getElementById("active-deliveries")
                ?.scrollIntoView({ behavior: "smooth" })
            }
            className="flex flex-col items-center gap-1 py-1 text-neutral-500 hover:text-orange-700"
          >
            <Package className="h-5 w-5" />
            <span className="text-[11px] font-medium">Shipments</span>
          </button>
          <button
            type="button"
            aria-label="Create new delivery"
            onClick={() => {
              const nextShowForm = !showForm;
              setShowForm(nextShowForm);
              if (nextShowForm) {
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
            className="-mt-7 flex h-14 w-14 items-center justify-center justify-self-center rounded-2xl bg-orange-500 text-white shadow-lg ring-4 ring-white transition hover:bg-orange-600"
          >
            <Plus className="h-7 w-7" />
          </button>
          <Link
            href="/track"
            className="flex flex-col items-center gap-1 py-1 text-neutral-500 hover:text-orange-700"
          >
            <PackageSearch className="h-5 w-5" />
            <span className="text-[11px] font-medium">Track</span>
          </Link>
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("citybike:customer-panel", {
                  detail: "profile",
                })
              )
            }
            className="flex flex-col items-center gap-1 py-1 text-neutral-500 hover:text-orange-700"
          >
            <UserCircle2 className="h-5 w-5" />
            <span className="text-[11px] font-medium">Profile</span>
          </button>
        </div>
      </nav>
    </div>
  );
}

/**
 * =========================================================
 * ORDER CARD
 * =========================================================
 */
function OrderCard({
  order: o,
  customerName,
  completed = false,
}: {
  order: OrderClient;
  customerName: string;
  completed?: boolean;
}) {
  const trackingType = getTrackingType(o.serviceType);

  return (
    <Link
      href={`/orders/${o._id}`}
      className={`block rounded-lg border bg-white p-4 transition ${
        completed
          ? "border-green-100 hover:border-green-300"
          : "border-neutral-200 hover:border-orange-300"
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          {/* CUSTOMER NAME */}
          <p className="font-semibold text-neutral-900">
            {customerName}
          </p>

          {/* PACKAGE DESCRIPTION */}
          {o.serviceType !== "international" && (
            <p className="mt-0.5 truncate text-sm text-neutral-500">
              {o.packageDescription}
            </p>
          )}

          {/* TRACKING NUMBER */}
          <p className="mt-1 font-mono text-xs font-semibold tracking-wide text-neutral-400">
            #{o.trackingNumber}
          </p>

          {/* ROUTE */}
          <p className="mt-2 flex items-center gap-1 text-sm text-neutral-500">
            <MapPin className="h-3.5 w-3.5" />

            {o.pickup.city} → {o.dropoff.city}

            {o.isInternational
              ? `, ${o.dropoff.country}`
              : ""}
          </p>

          {/* DRIVER */}
          {o.driver && (
            <p className="mt-1 text-sm text-neutral-500">
              Driver: {o.driver.name}
            </p>
          )}

          {/* ETA */}
          {o.eta && !completed && (
            <p className="mt-1 text-sm text-neutral-500">
              ETA: {new Date(o.eta).toLocaleString()}
            </p>
          )}

          {/* ------------------------------------------------
              TRACKING TYPE
              ------------------------------------------------

              International Cargo:
                Cargo Tracking

              DHL Express:
                DHL Express Tracking

              Standard deliveries:
                Nothing shown here
          */}
          {trackingType !== "standard" && (
            <div className="mt-3">
              <TrackingTypeBadge
                serviceType={o.serviceType}
              />

              <p className="mt-1 text-[11px] text-neutral-400">
                {getTrackingTitle(o.serviceType)}
              </p>
            </div>
          )}
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1.5">
          {/* STATUS */}
          <StatusBadge status={o.status} />

          {/* SERVICE TYPE */}
          <span
            className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${getServiceBadge(
              o.serviceType
            )}`}
          >
            {getServiceLabel(o.serviceType)}
          </span>

          {/* PRICE */}
          {o.price != null && o.serviceType !== "local" && (
              <span className="text-xs font-medium text-neutral-500">
                ₦{o.price.toLocaleString()}
              </span>
            )}

          {/* ------------------------------------------------
              INTERNATIONAL SERVICE INDICATOR
              ------------------------------------------------

              IMPORTANT:
              We no longer use one generic international
              indicator.

              International Cargo gets its own UI.
              DHL Express gets its own UI.
          */}
          {o.serviceType === "international" && (
            <span className="flex items-center gap-1 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-700">
              <Boxes className="h-3 w-3" />
              International Cargo
            </span>
          )}

          {o.serviceType === "dhl_express" && (
            <span className="flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[11px] font-medium text-red-700">
              <Plane className="h-3 w-3" />
              DHL Express
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

/**
 * =========================================================
 * CREATED ORDER
 * =========================================================
 */
interface CreatedOrder {
  _id: string;
  trackingNumber: string;
  paymentMethod: "bank_transfer" | "paystack" | "wallet";
  paymentStatus: "pending" | "paid" | "failed";
  price?: number;
  originalPrice?: number;
  discountCode?: string;
  discountAmountNaira?: number;
}

/**
 * =========================================================
 * NEW ORDER FORM
 * =========================================================
 */
function NewOrderForm({
  onCreated,
  initialSenderEmail,
}: {
  onCreated: () => void;
  initialSenderEmail: string;
}) {
  const [pickupCountry, setPickupCountry] =
    useState("Nigeria");

  const [pickupAddress, setPickupAddress] = useState("");
  const [pickupCity, setPickupCity] = useState("");
  const [pickupState, setPickupState] = useState("");
  const [pickupPostalCode, setPickupPostalCode] = useState("");
  const [pickupDirections, setPickupDirections] = useState("");

  const [dropoffAddress, setDropoffAddress] = useState("");
  const [dropoffCity, setDropoffCity] = useState("");
  const [dropoffState, setDropoffState] = useState("");
  const [dropoffPostalCode, setDropoffPostalCode] =
    useState("");
  const [dropoffDirections, setDropoffDirections] =
    useState("");

  const [dropoffCountry, setDropoffCountry] =
    useState("Nigeria");

  const [serviceType, setServiceType] =
    useState<ServiceType>("local");

  const [shippingSpeed, setShippingSpeed] =
    useState<ShippingSpeed>("standard");

  const [packageDescription, setPackageDescription] =
    useState("");

  const [packageSize, setPackageSize] = useState<
    "small" | "medium" | "large"
  >("small");

  const [weightKg, setWeightKg] = useState("");

  const [recipientName, setRecipientName] = useState("");

  const [recipientPhoneCode, setRecipientPhoneCode] =
    useState("+234");

  const [recipientPhone, setRecipientPhone] = useState("");
  const [alternativePhone, setAlternativePhone] = useState("");
  const [senderEmail, setSenderEmail] = useState(initialSenderEmail);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [declaredItemValue, setDeclaredItemValue] = useState("");
  const [discountCode, setDiscountCode] = useState("");

  const [paymentMethod, setPaymentMethod] = useState<
    "bank_transfer" | "paystack" | "wallet"
  >("bank_transfer");

  const [error, setError] = useState("");
  const [locationNotice, setLocationNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [createdOrder, setCreatedOrder] =
    useState<CreatedOrder | null>(null);

  const [uploading, setUploading] = useState(false);
  const [uploadDone, setUploadDone] = useState(false);
  const [walletPaid, setWalletPaid] = useState(false);
  const [paymentWorking, setPaymentWorking] = useState(false);

  /**
   * International Cargo and DHL Express remain separate
   * service types, while either pickup or drop-off can be abroad.
   */
  const isInternational =
    pickupCountry.trim().toLowerCase() !==
    dropoffCountry.trim().toLowerCase();

  const finalServiceType =
    isInternational && serviceType !== "dhl_express"
      ? "international"
      : serviceType;

  const isInternationalShipment =
    isInternational ||
    finalServiceType === "international" ||
    finalServiceType === "dhl_express";

  const bankTransferDetails = isInternationalShipment
    ? {
        heading: "💳 INTERNATIONAL SHIPPING PAYMENT DETAILS",
        bank: "Providus Bank",
        accountName: "CITYBIKE LOG. & GLOBAL SER. LTD",
        accountNumber: "1309629802",
      }
    : {
        heading: "💳 Payment Details – CityBike Logistics",
        bank: "Moniepoint MFB",
        accountName: "CityBike Logistics Global Service Ltd",
        accountNumber: "5256910759",
      };

  const requiresWeight =
    finalServiceType === "international" ||
    finalServiceType === "interstate";
  const isWhatsAppFlow =
    WHATSAPP_PRICED_TYPES.has(finalServiceType);

  async function payForOrder(order: CreatedOrder) {
    setError("");
    setPaymentWorking(true);
    try {
      if (order.paymentMethod === "paystack") {
        const response = await fetch(`/api/orders/${order._id}/paystack`, {
          method: "POST",
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not start Paystack payment.");
        window.location.assign(body.authorizationUrl);
        return;
      }
      if (order.paymentMethod === "wallet") {
        const response = await fetch(`/api/orders/${order._id}/wallet-payment`, {
          method: "POST",
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not pay with wallet.");
        setWalletPaid(true);
        setTimeout(onCreated, 1200);
      }
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : "Could not complete payment.");
    } finally {
      setPaymentWorking(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    setError("");
    setSubmitting(true);
    try {
      const [pickupResult, dropoffResult] = await Promise.all([
        geocodeAddressOptional(pickupAddress, pickupCity, pickupCountry),
        geocodeAddressOptional(dropoffAddress, dropoffCity, dropoffCountry),
      ]);
      const pickupLoc = pickupResult.location;
      const dropoffLoc = dropoffResult.location;
      const missingLocations = [
        pickupResult.error ? "pickup" : "",
        dropoffResult.error ? "delivery" : "",
      ].filter(Boolean);
      setLocationNotice(
        missingLocations.length
          ? `Map assistance could not locate the ${missingLocations.join(
              " and "
            )} address. Your manual address will still be submitted.`
          : ""
      );

      /**
       * CREATE ORDER
       *
       * Convert local service to international when the route crosses
       * borders, matching the order API's service-type normalization.
       *
       * "international" remains International Cargo.
       * "dhl_express" remains DHL Express.
       */
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pickup: {
            address: pickupAddress,
            city: pickupCity,
            country: pickupCountry,
            state: pickupState || undefined,
            postalCode:
              pickupPostalCode || undefined,
            directions: pickupDirections || undefined,
            ...(pickupLoc || {}),
          },

          dropoff: {
            address: dropoffAddress,
            city: dropoffCity,
            country: dropoffCountry,
            state: dropoffState || undefined,
            postalCode:
              dropoffPostalCode || undefined,
            directions: dropoffDirections || undefined,
            ...(dropoffLoc || {}),
          },

          serviceType: finalServiceType,

          shippingSpeed,

          packageDescription,

          packageSize,

          weightKg:
            requiresWeight && weightKg
              ? parseFloat(weightKg)
              : undefined,

          recipientName,

          recipientPhone: `${
            recipientPhoneCode || "+234"
          }${recipientPhone}`,

          recipientPhoneCode:
            recipientPhoneCode || "+234",

          senderEmail: senderEmail.trim() || undefined,
          recipientEmail: recipientEmail.trim() || undefined,
          alternativePhone: alternativePhone.trim() || undefined,
          declaredItemValueNaira: declaredItemValue
            ? Number(declaredItemValue)
            : undefined,
          discountCode: discountCode.trim() || undefined,

          paymentMethod: isWhatsAppFlow ? "bank_transfer" : paymentMethod,
        }),
      });

      let data: {
        error?: string;
        order?: CreatedOrder;
      } = {};

      try {
        data = await res.json();
      } catch {
        data = {};
      }

      if (!res.ok || !data.order) {
        setError(
          data.error || "Could not create order"
        );
        return;
      }

      setCreatedOrder(data.order);

      if (data.order.price === 0) {
        setTimeout(onCreated, 1200);
      } else if (!isWhatsAppFlow && paymentMethod !== "bank_transfer") {
        await payForOrder(data.order);
      }
    } finally {
      setSubmitting(false);
    }
  }

  /**
   * PAYMENT PROOF UPLOAD
   */
  async function handleProofUpload(file: File) {
    if (!createdOrder) return;

    setUploading(true);

    try {
      const url = await uploadPaymentProof(
        createdOrder._id,
        file
      );

      const res = await fetch(
        `/api/orders/${createdOrder._id}/payment-proof`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            proofUrl: url,
          }),
        }
      );

      if (res.ok) {
        setUploadDone(true);
        setTimeout(onCreated, 1500);
      } else {
        setError(
          "Could not save proof of payment, please try again."
        );
      }
    } catch {
      setError("Upload failed, please try again.");
    } finally {
      setUploading(false);
    }
  }

  /**
   * ORDER CREATED
   */
  if (createdOrder) {
    return (
      <div className="mt-4 space-y-4 rounded-lg border border-green-200 bg-green-50 p-5 text-center">
        <p className="text-sm text-green-700">
          Order created! Your tracking number is
        </p>

        <p className="mt-1 font-mono text-xl font-bold tracking-wide text-green-800">
          #{createdOrder.trackingNumber}
        </p>

        {createdOrder.price != null && createdOrder.discountAmountNaira ? (
          <div className="mt-2 text-sm text-neutral-700">
            <p>
              Before discount:{" "}
              <span className="line-through">
                ₦{createdOrder.originalPrice?.toLocaleString("en-NG")}
              </span>
            </p>
            <p className="text-green-700">
              {createdOrder.discountCode} discount: −₦
              {createdOrder.discountAmountNaira.toLocaleString("en-NG")}
            </p>
            <p className="mt-1 font-semibold">
              Amount due: ₦{createdOrder.price.toLocaleString("en-NG")}
            </p>
          </div>
        ) : createdOrder.price != null && (
          <p className="mt-1 text-sm text-neutral-700">
            Estimated cost:{" "}
            <span className="font-semibold">
              ₦{createdOrder.price.toLocaleString("en-NG")}
            </span>
          </p>
        )}
        {createdOrder.price == null && (
          <p className="text-sm text-neutral-700">
            Your booking is recorded. Our team will confirm the delivery price before you pay.
          </p>
        )}
        {locationNotice && (
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            {locationNotice}
          </p>
        )}

        {isWhatsAppFlow ? (
          <div className="mt-4 rounded-lg border border-green-300 bg-white p-4 text-left">
            <h3 className="text-sm font-semibold text-green-800">
              Complete your order on WhatsApp
            </h3>

            <p className="mt-1 text-sm text-neutral-600">
              Chat with us directly — we&apos;ll let you know the delivery fee and confirm payment for your order there.
            </p>

            <a
              href={whatsappLink(createdOrder.trackingNumber)}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() =>
                setTimeout(onCreated, 500)
              }
              className="mt-3 inline-flex items-center gap-2 rounded-md bg-green-600 px-4 py-2 text-sm font-medium text-white hover:bg-green-700"
            >
              <MessageCircle className="h-4 w-4" />
              Continue on WhatsApp
            </a>
          </div>
        ) : createdOrder.price === 0 ? (
          <p className="mt-3 rounded-lg border border-green-200 bg-white p-3 text-sm text-green-800">
            Your discount covers the full delivery price. No payment is due.
          </p>
        ) : createdOrder.price != null && createdOrder.paymentMethod === "paystack" ? (
          <div className="mt-4 rounded-lg border border-orange-200 bg-orange-50 p-4 text-left">
            <p className="text-sm text-orange-800">
              Pay securely by card, bank, or bank transfer through Paystack.
            </p>
            <button
              type="button"
              onClick={() => void payForOrder(createdOrder)}
              disabled={paymentWorking}
              className="mt-3 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
            >
              {paymentWorking ? "Connecting to Paystack…" : "Continue to payment"}
            </button>
          </div>
        ) : createdOrder.price != null && createdOrder.paymentMethod === "wallet" ? (
          <div className="mt-4 rounded-lg border border-orange-200 bg-orange-50 p-4 text-left">
            <p className="text-sm text-orange-800">
              {walletPaid ? "Wallet payment confirmed." : "Pay for this delivery using your wallet balance."}
            </p>
            {!walletPaid && (
              <button
                type="button"
                onClick={() => void payForOrder(createdOrder)}
                disabled={paymentWorking}
                className="mt-3 rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
              >
                {paymentWorking ? "Processing…" : "Pay with wallet"}
              </button>
            )}
          </div>
        ) : (
          createdOrder.price != null &&
          createdOrder.paymentMethod === "bank_transfer" &&
          !uploadDone && (
            <div className="mt-4 rounded-lg border border-orange-200 bg-orange-50 p-4 text-left">
              <h3 className="text-sm font-semibold text-orange-800">
                {bankTransferDetails.heading}
              </h3>

              <p className="mt-1 text-sm text-orange-700">
                Kindly make payment to:
              </p>

              <div className="mt-2 text-sm text-neutral-700">
                <p>
                  <strong>Bank:</strong>{" "}
                  {bankTransferDetails.bank}
                </p>

                <p>
                  <strong>Account Name:</strong>{" "}
                  {bankTransferDetails.accountName}
                </p>

                <p>
                  <strong>Account Number:</strong>{" "}
                  {bankTransferDetails.accountNumber}
                </p>
              </div>

              <p className="mt-2 text-xs text-orange-700">
                ✅ Please send payment confirmation
                after transfer to{" "}
                <a
                  href="mailto:Citybikelogistics1@gmail.com"
                  className="underline"
                >
                  Citybikelogistics1@gmail.com
                </a>
                . Thank you!
              </p>

              <input
                type="file"
                accept="image/*,.pdf"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];

                  if (file) {
                    handleProofUpload(file);
                  }
                }}
                className="mt-3 block text-sm"
              />

              {uploading && (
                <p className="mt-2 text-xs text-neutral-500">
                  Uploading...
                </p>
              )}
            </div>
          )
        )}

        {error && (
          <p className="mt-2 text-left text-sm text-red-600" role="alert">
            {error}
          </p>
        )}

        {uploadDone && (
          <p className="mt-2 text-sm text-green-700">
            Proof uploaded! We&apos;ll confirm your
            payment shortly.
          </p>
        )}
      </div>
    );
  }

  /**
   * NEW ORDER FORM
   */
  return (
    <form
      onSubmit={handleSubmit}
      className="mt-4 space-y-4 rounded-lg border border-neutral-200 bg-white p-5"
    >
      {/* SERVICE TYPE */}
      <div>
        <label className="mb-1 block text-sm font-medium text-neutral-700">
          Service type
        </label>

        <select
          value={serviceType}
          onChange={(e) =>
            setServiceType(
              e.target.value as ServiceType
            )
          }
          className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
        >
          {Object.entries(SERVICE_TYPE_LABELS).map(
            ([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            )
          )}
        </select>
      </div>

      {finalServiceType === "international" && (
        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Shipping speed
          </label>
          <select
            value={shippingSpeed}
            onChange={(e) =>
              setShippingSpeed(e.target.value as ShippingSpeed)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          >
            <option value="standard">Standard</option>
            <option value="express">Express</option>
          </select>
        </div>
      )}

      {/* PICKUP / DROPOFF */}
      <div className="grid gap-4 sm:grid-cols-2">
        <fieldset className="space-y-2 rounded-md border border-neutral-200 p-3">
          <legend className="px-1 text-xs font-semibold text-neutral-500">
            PICKUP ({pickupCountry})
          </legend>

          <select
            value={pickupCountry}
            onChange={(e) =>
              setPickupCountry(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          >
            {COUNTRY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <input
            required
            placeholder="Street, landmark, bus stop, estate, or compound"
            maxLength={500}
            value={pickupAddress}
            onChange={(e) =>
              setPickupAddress(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <input
            required
            placeholder="City (e.g. Ibadan)"
            maxLength={100}
            value={pickupCity}
            onChange={(e) =>
              setPickupCity(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <input
            placeholder="State / region (e.g. Oyo)"
            value={pickupState}
            onChange={(e) =>
              setPickupState(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <textarea
            value={pickupDirections}
            onChange={(e) => setPickupDirections(e.target.value)}
            placeholder="Additional pickup directions (optional)"
            maxLength={500}
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <input
            placeholder="Postcode / ZIP"
            value={pickupPostalCode}
            onChange={(e) =>
              setPickupPostalCode(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </fieldset>

        <fieldset className="space-y-2 rounded-md border border-neutral-200 p-3">
          <legend className="px-1 text-xs font-semibold text-neutral-500">
            DROP-OFF{" "}
            {isInternational && "(International)"}
          </legend>

          <input
            required
            placeholder="Street, landmark, bus stop, estate, or compound"
            maxLength={500}
            value={dropoffAddress}
            onChange={(e) =>
              setDropoffAddress(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <input
            required
            placeholder="City"
            maxLength={100}
            value={dropoffCity}
            onChange={(e) =>
              setDropoffCity(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          {finalServiceType === "interstate" ? (
            <select
              required
              value={dropoffState}
              onChange={(e) => setDropoffState(e.target.value)}
              className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
            >
              <option value="">Select destination state</option>
              {INTERSTATE_DELIVERY_DESTINATIONS.map(({ state }) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          ) : (
            <input
              placeholder="State / region"
              value={dropoffState}
              onChange={(e) => setDropoffState(e.target.value)}
              className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
            />
          )}

          <textarea
            value={dropoffDirections}
            onChange={(e) => setDropoffDirections(e.target.value)}
            placeholder="Additional delivery directions (optional)"
            maxLength={500}
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <input
            placeholder="Postcode / ZIP"
            value={dropoffPostalCode}
            onChange={(e) =>
              setDropoffPostalCode(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />

          <select
            value={dropoffCountry}
            onChange={(e) =>
              setDropoffCountry(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          >
            {COUNTRY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </fieldset>
      </div>

      {/* PACKAGE DETAILS */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Package description
          </label>

          <input
            required
            value={packageDescription}
            onChange={(e) =>
              setPackageDescription(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </div>

        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Package size
          </label>

          <select
            value={packageSize}
            onChange={(e) =>
              setPackageSize(
                e.target.value as
                  | "small"
                  | "medium"
                  | "large"
              )
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          >
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </select>
        </div>

        {/* WEIGHT FOR INTERNATIONAL SHIPMENTS */}
        {requiresWeight && (
          <div>
            <label className="mb-1 block text-sm font-medium text-neutral-700">
              Package weight (kg)
            </label>

            <input
              required
              type="number"
              step="any"
              min="0.1"
              max={finalServiceType === "interstate" ? 4 : undefined}
              value={weightKg}
              onChange={(e) =>
                setWeightKg(e.target.value)
              }
              className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
            />
            {finalServiceType === "interstate" && (
              <p className="mt-1 text-xs text-neutral-500">
                Interstate rate covers parcels weighing up to 4 kg.
              </p>
            )}
          </div>
        )}

        {/* RECIPIENT */}
        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Recipient name
          </label>

          <input
            required
            value={recipientName}
            onChange={(e) =>
              setRecipientName(e.target.value)
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </div>

        {/* PHONE */}
        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Recipient phone
          </label>

          <div className="flex gap-2">
            <input
              value={recipientPhoneCode}
              onChange={(e) =>
                setRecipientPhoneCode(e.target.value)
              }
              placeholder="+234"
              className="w-24 rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
            />

            <input
              required
              value={recipientPhone}
              onChange={(e) =>
                setRecipientPhone(e.target.value)
              }
              className="flex-1 rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
            />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Alternative phone (optional)
          </label>
          <input
            type="tel"
            maxLength={32}
            value={alternativePhone}
            onChange={(e) => setAlternativePhone(e.target.value)}
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          />
        </div>
        <label className="text-sm font-medium">
          Sender email
          <input
            required
            type="email"
            value={senderEmail}
            onChange={(e) => setSenderEmail(e.target.value)}
            className="mt-1 w-full rounded-md border border-neutral-300 p-2"
          />
        </label>
        <label className="text-sm font-medium">
          Receiver email (optional)
          <input
            type="email"
            value={recipientEmail}
            onChange={(e) => setRecipientEmail(e.target.value)}
            className="mt-1 w-full rounded-md border border-neutral-300 p-2"
          />
        </label>
        <label className="text-sm font-medium">
          Declared item value (optional)
          <input
            type="number"
            min="0"
            step="0.01"
            value={declaredItemValue}
            onChange={(e) => setDeclaredItemValue(e.target.value)}
            className="mt-1 w-full rounded-md border border-neutral-300 p-2"
          />
        </label>
      </div>

      {/* PAYMENT */}
      {finalServiceType !== "local" && (
        <label className="block text-sm font-medium text-neutral-700">
          Discount code (optional)
          <input
            value={discountCode}
            onChange={(event) => setDiscountCode(event.target.value.toUpperCase())}
            maxLength={24}
            className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
            placeholder="Enter promotional code"
          />
        </label>
      )}
      {finalServiceType === "local" ? (
        <div className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">
          No price shown here — you&apos;ll be told the local delivery fee and can arrange payment directly on WhatsApp after you submit.
        </div>
      ) : (
        <div>
          <label className="mb-1 block text-sm font-medium text-neutral-700">
            Payment Method
          </label>

          <select
            value={paymentMethod}
            onChange={(e) =>
              setPaymentMethod(
                e.target.value as
                  | "bank_transfer"
                  | "paystack"
                  | "wallet"
              )
            }
            className="w-full rounded-md border border-neutral-300 px-3 py-1.5 text-sm"
          >
            <option value="bank_transfer">
              Bank Transfer
            </option>

            <option value="paystack">
              Paystack — card, bank, or transfer
            </option>
            <option value="wallet">Delivery wallet</option>
          </select>
        </div>
      )}

      {/* ERROR */}
      {locationNotice && (
        <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
          {locationNotice}
        </p>
      )}
      {error && (
        <p className="text-sm text-red-600">{error}</p>
      )}

      {/* SUBMIT */}
      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
      >
        {submitting
          ? "Submitting order..."
          : "Submit Order"}
      </button>
    </form>
  );
}