"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { useParams, useRouter } from "next/navigation";
import Link from "next/link";

import { useAuth } from "@/context/AuthContext";

import {
  DHL_STATUS_LABELS,
  INTERNATIONAL_STATUS_LABELS,
  OrderClient,
  OrderStatus,
  SERVICE_TYPE_LABELS,
} from "@/types";

import StatusBadge from "@/components/ui/statusbadge";
import LiveMap from "@/components/map/livemapClient";
import ChatBox from "@/components/chat/chatBox";
import UkNigeriaInvoiceCard from "@/components/orders/UkNigeriaInvoiceCard";

import {
  supabase,
  orderLocationChannel,
} from "@/libs/supabaseClient";

import {
  ArrowLeft,
  Package,
  User as UserIcon,
  Truck,
  Globe2,
  Copy,
  Plane,
  Ship,
  FileCheck,
  Printer,
} from "lucide-react";

/* =========================================================
   TYPES
========================================================= */

/*
 * The backend status route supports an optional description
 * on every status history entry.
 *
 * Some older versions of OrderClient may not include
 * "description" in the TypeScript type yet, so we extend
 * the history entry locally here.
 */
type OrderHistoryEntry = {
  status: OrderStatus;
  at: string | Date;
  description?: string;
};

type OrderWithHistoryDescription = Omit<
  OrderClient,
  "statusHistory"
> & {
  statusHistory?: OrderHistoryEntry[];
};

/* =========================================================
   SERVICE HELPERS
========================================================= */

function isInternationalCargo(order: OrderClient) {
  return order.serviceType === "international";
}

function isDhlExpress(order: OrderClient) {
  return order.serviceType === "dhl_express";
}

function isInternationalService(order: OrderClient) {
  return (
    order.serviceType === "international" ||
    order.serviceType === "dhl_express" ||
    order.isInternational
  );
}

/* =========================================================
   TIMELINE DESCRIPTION
========================================================= */

function getTimelineDescription(
  status: OrderStatus,
  order: OrderClient
): string {
  /* -------------------------------------------------------
     INTERNATIONAL CARGO
  ------------------------------------------------------- */

  if (isInternationalCargo(order)) {
    switch (status) {
      case "pending":
        return "International cargo shipment created.";

      case "shipment_created":
        return "International cargo shipment documentation has been created.";

      case "awaiting_batching":
        return "Cargo is awaiting batching and export preparation.";

      case "added_to_batch":
        return "Cargo has been added to an international shipment batch.";

      case "ready_for_shipping":
        return "Cargo is ready for international shipping.";

      case "left_origin":
        return `Cargo has left ${order.pickup.city} and is proceeding through export processing.`;

      case "confirmed":
        return "International cargo shipment confirmed by CityBike Logistics.";

      case "assigned":
        return "Cargo handling team assigned to this shipment.";

      case "assigned_courier":
        return "A courier has been assigned to handle the shipment.";

      case "picked_up":
        return `Cargo received from ${order.pickup.city}.`;

      case "awaiting_dispatch":
        return "Cargo is awaiting export documentation and shipment processing.";

      case "dispatched":
        return "Cargo dispatched for international export processing.";

      case "in_transit":
        return `Cargo is in international transit to ${order.dropoff.city}, ${order.dropoff.country}.`;

      case "landed":
        return `Cargo has arrived in ${order.dropoff.country} and is proceeding through destination processing.`;

      case "customs_processing":
        return `Cargo is currently undergoing customs processing in ${order.dropoff.country}.`;

      case "destination_hub":
        return `Cargo arrived at the destination hub in ${order.dropoff.city}.`;

      case "out_for_delivery":
        return `Cargo cleared for final delivery in ${order.dropoff.city}.`;

      case "delivered_by_courier":
        return `Cargo has been delivered by courier in ${order.dropoff.city}.`;

      case "delivery_confirmed":
        return "Delivery has been confirmed.";

      case "delivered":
        return `Cargo delivered to ${order.dropoff.city}, ${order.dropoff.country}.`;

      case "cancelled":
        return "International cargo shipment cancelled.";

      default:
        return "International cargo status updated.";
    }
  }

  /* -------------------------------------------------------
     DHL EXPRESS
  ------------------------------------------------------- */

  if (isDhlExpress(order)) {
    switch (status) {
      case "pending":
        return "DHL Express shipment created.";

      case "shipment_created":
        return "DHL Express shipment documentation has been created.";

      case "awaiting_batching":
        return "Shipment is awaiting processing.";

      case "added_to_batch":
        return "Shipment has been added to the processing batch.";

      case "ready_for_shipping":
        return "Shipment is ready for dispatch.";

      case "confirmed":
        return "DHL Express shipment confirmed.";

      case "assigned":
        return "Shipment assigned for pickup.";

      case "assigned_courier":
        return "Courier assigned to the shipment.";

      case "picked_up":
        return `Shipment picked up from ${order.pickup.city}.`;

      case "awaiting_dispatch":
        return "Shipment processed at the origin facility.";

      case "dispatched":
        return "Shipment departed the origin facility.";

      case "left_origin":
        return "Shipment has left the origin country.";

      case "in_transit":
        return `Shipment is in DHL Express transit to ${order.dropoff.city}.`;

      case "landed":
        return `Shipment has arrived in ${order.dropoff.country}.`;

      case "customs_processing":
        return `Shipment is undergoing customs processing in ${order.dropoff.country}.`;

      case "destination_hub":
        return `Shipment arrived at the destination facility in ${order.dropoff.city}.`;

      case "out_for_delivery":
        return `DHL Express shipment is out for delivery in ${order.dropoff.city}.`;

      case "delivered_by_courier":
        return `DHL Express shipment has been delivered by courier.`;

      case "delivery_confirmed":
        return "DHL Express delivery has been confirmed.";

      case "delivered":
        return `DHL Express shipment delivered to ${order.dropoff.city}.`;

      case "cancelled":
        return "DHL Express shipment cancelled.";

      default:
        return "DHL Express shipment status updated.";
    }
  }

  /* -------------------------------------------------------
     DOMESTIC
  ------------------------------------------------------- */

  switch (status) {
    case "pending":
      return "Order placed.";

    case "shipment_created":
      return "Shipment has been created.";

    case "awaiting_batching":
      return "Order is awaiting batching.";

    case "added_to_batch":
      return "Order has been added to a delivery batch.";

    case "ready_for_shipping":
      return "Package is ready for shipping.";

    case "left_origin":
      return "Package has left the origin facility.";

    case "confirmed":
      return "Order confirmed by CityBike Logistics.";

    case "assigned":
      return "Driver assigned to this delivery.";

    case "assigned_courier":
      return "Courier assigned to this delivery.";

    case "picked_up":
      return `Package picked up from ${order.pickup.city}.`;

    case "awaiting_dispatch":
      return "Awaiting dispatch for the next delivery stage.";

    case "dispatched":
      return "Package dispatched.";

    case "in_transit":
      return `Package is in transit to ${order.dropoff.city}.`;

    case "landed":
      return `Package has arrived in ${order.dropoff.city}.`;

    case "customs_processing":
      return "Package is undergoing customs processing.";

    case "destination_hub":
      return `Arrived at destination hub in ${order.dropoff.city}.`;

    case "out_for_delivery":
      return `Out for delivery in ${order.dropoff.city}.`;

    case "delivered_by_courier":
      return "Package delivered by courier.";

    case "delivery_confirmed":
      return "Delivery has been confirmed.";

    case "delivered":
      return `Delivered to ${order.dropoff.city}.`;

    case "cancelled":
      return "Order cancelled.";

    default:
      return "Status updated.";
  }
}

/* =========================================================
   TIMELINE STAGE
========================================================= */

function getTimelineStage(
  status: OrderStatus,
  order: OrderClient
): string {
  /* -------------------------------------------------------
     INTERNATIONAL CARGO
  ------------------------------------------------------- */

  if (isInternationalCargo(order)) {
    switch (status) {
      case "pending":
        return "Shipment Created";

      case "shipment_created":
        return "Documentation Created";

      case "awaiting_batching":
        return "Awaiting Batching";

      case "added_to_batch":
        return "Added to Shipment Batch";

      case "ready_for_shipping":
        return "Ready for Shipping";

      case "left_origin":
        return "Left Origin";

      case "confirmed":
        return "Cargo Confirmed";

      case "assigned":
        return "Cargo Handling Assigned";

      case "assigned_courier":
        return "Courier Assigned";

      case "picked_up":
        return "Cargo Received";

      case "awaiting_dispatch":
        return "Documentation & Export Preparation";

      case "dispatched":
        return "Export Processing";

      case "in_transit":
        return "International Transit";

      case "landed":
        return "Shipment Landed";

      case "customs_processing":
        return "Customs Processing";

      case "destination_hub":
        return "Destination Hub";

      case "out_for_delivery":
        return "Final Delivery";

      case "delivered_by_courier":
        return "Delivered by Courier";

      case "delivery_confirmed":
        return "Delivery Confirmed";

      case "delivered":
        return "Delivered";

      case "cancelled":
        return "Cancelled";

      default:
        return "Shipment Update";
    }
  }

  /* -------------------------------------------------------
     DHL EXPRESS
  ------------------------------------------------------- */

  if (isDhlExpress(order)) {
    switch (status) {
      case "pending":
        return "Shipment Created";

      case "shipment_created":
        return "Shipment Documentation";

      case "awaiting_batching":
        return "Awaiting Processing";

      case "added_to_batch":
        return "Added to Processing Batch";

      case "ready_for_shipping":
        return "Ready for Shipping";

      case "left_origin":
        return "Left Origin";

      case "confirmed":
        return "Shipment Confirmed";

      case "assigned":
        return "Pickup Assigned";

      case "assigned_courier":
        return "Courier Assigned";

      case "picked_up":
        return "Shipment Picked Up";

      case "awaiting_dispatch":
        return "Origin Facility Processing";

      case "dispatched":
        return "Departed Facility";

      case "in_transit":
        return "DHL Express Transit";

      case "landed":
        return "Shipment Landed";

      case "customs_processing":
        return "Customs Clearance";

      case "destination_hub":
        return "Destination Facility";

      case "out_for_delivery":
        return "Out for Delivery";

      case "delivered_by_courier":
        return "Delivered by Courier";

      case "delivery_confirmed":
        return "Delivery Confirmed";

      case "delivered":
        return "Delivered";

      case "cancelled":
        return "Cancelled";

      default:
        return "Shipment Update";
    }
  }

  /* -------------------------------------------------------
     DOMESTIC
  ------------------------------------------------------- */

  switch (status) {
    case "pending":
      return "Order Created";

    case "shipment_created":
      return "Shipment Created";

    case "awaiting_batching":
      return "Awaiting Batching";

    case "added_to_batch":
      return "Added to Batch";

    case "ready_for_shipping":
      return "Ready for Shipping";

    case "left_origin":
      return "Left Origin";

    case "confirmed":
      return "Order Confirmed";

    case "assigned":
      return "Driver Assigned";

    case "assigned_courier":
      return "Courier Assigned";

    case "picked_up":
      return "Picked Up";

    case "awaiting_dispatch":
      return "Awaiting Dispatch";

    case "dispatched":
      return "Dispatched";

    case "in_transit":
      return "In Transit";

    case "landed":
      return "Arrived";

    case "customs_processing":
      return "Customs Processing";

    case "destination_hub":
      return "Destination Hub";

    case "out_for_delivery":
      return "Out for Delivery";

    case "delivered_by_courier":
      return "Delivered by Courier";

    case "delivery_confirmed":
      return "Delivery Confirmed";

    case "delivered":
      return "Delivered";

    case "cancelled":
      return "Cancelled";

    default:
      return "Status Update";
  }
}

/* =========================================================
   SERVICE PRESENTATION
========================================================= */

function getServicePresentation(order: OrderClient) {
  if (isInternationalCargo(order)) {
    return {
      title: "International Cargo",
      description:
        "International cargo shipment tracking",
      icon: Ship,
      badgeClass:
        "border-orange-200 bg-orange-50 text-orange-700",
      activeDotClass:
        "bg-orange-500",
      iconClass:
        "text-orange-600",
    };
  }

  if (isDhlExpress(order)) {
    return {
      title: "DHL Express",
      description:
        "DHL Express international shipment tracking",
      icon: Plane,
      badgeClass:
        "border-red-200 bg-red-50 text-red-700",
      activeDotClass:
        "bg-red-500",
      iconClass:
        "text-red-600",
    };
  }

  return {
    title:
      SERVICE_TYPE_LABELS[order.serviceType],
    description: "Delivery tracking",
    icon: Truck,
    badgeClass:
      "border-neutral-200 bg-neutral-50 text-neutral-700",
    activeDotClass:
      "bg-orange-500",
    iconClass:
      "text-orange-600",
  };
}

/* =========================================================
   ORDER DETAIL PAGE
========================================================= */

export default function OrderDetailPage() {
  const { user, loading } = useAuth();

  const router = useRouter();
  const params = useParams();

  const orderId =
    params?.orderId as string;

  const [order, setOrder] =
    useState<OrderClient | null>(null);

  const [error, setError] =
    useState("");

  const [copied, setCopied] =
    useState(false);

  const [driverPosition, setDriverPosition] =
    useState<{
      lat: number;
      lng: number;
    } | null>(null);

  /* =======================================================
     SORT HISTORY

     IMPORTANT:
     This hook MUST be before every conditional return.
     This fixes the React "change in the order of Hooks"
     error.
  ======================================================= */

  const sortedStatusHistory =
    useMemo<OrderHistoryEntry[]>(() => {
      const currentOrder =
        order as OrderWithHistoryDescription | null;

      return [
        ...(currentOrder?.statusHistory ?? []),
      ].sort(
        (a, b) =>
          new Date(a.at).getTime() -
          new Date(b.at).getTime()
      );
    }, [order]);

  const sortedInternationalHistory =
    useMemo(
      () =>
        [
          ...((order as OrderWithHistoryDescription | null)
            ?.internationalStatusHistory ?? []),
        ].sort(
          (a, b) =>
            new Date(a.at).getTime() -
            new Date(b.at).getTime()
        ),
      [order]
    );

  const sortedDhlHistory =
    useMemo(
      () =>
        [
          ...((order as OrderWithHistoryDescription | null)
            ?.dhlStatusHistory ?? []),
        ].sort(
          (a, b) =>
            new Date(a.at).getTime() -
            new Date(b.at).getTime()
        ),
      [order]
    );

  /* =======================================================
     FETCH ORDER
  ======================================================= */

  const fetchOrder =
    useCallback(async () => {
      if (!orderId) return;

      try {
        const res = await fetch(
          `/api/orders/${orderId}`,
          {
            method: "GET",
            cache: "no-store",
          }
        );

        if (res.ok) {
          const data =
            await res.json();

          setOrder(data.order);

          if (
            data.order?.lastLocation
          ) {
            setDriverPosition({
              lat:
                data.order.lastLocation
                  .lat,
              lng:
                data.order.lastLocation
                  .lng,
            });
          }
        } else {
          const data =
            await res
              .json()
              .catch(() => ({}));

          setError(
            data.error ||
              "Could not load order"
          );
        }
      } catch {
        setError(
          "Could not connect to the server."
        );
      }
    }, [orderId]);

  /* =======================================================
     CANCEL ORDER
  ======================================================= */

  async function cancelOrder() {
    if (!order) return;

    const confirmCancel =
      window.confirm(
        "Are you sure you want to cancel this order? This action cannot be undone."
      );

    if (!confirmCancel) return;

    try {
      const res = await fetch(
        `/api/orders/${orderId}/status`,
        {
          method: "POST",
          headers: {
            "Content-Type":
              "application/json",
          },
          body: JSON.stringify({
            status: "cancelled",
            description:
              "Order cancelled by customer.",
          }),
        }
      );

      if (res.ok) {
        await fetchOrder();
        setError("");
      } else {
        const data =
          await res
            .json()
            .catch(() => ({}));

        setError(
          data.error ||
            "Could not cancel order"
        );
      }
    } catch {
      setError(
        "Could not connect to the server."
      );
    }
  }

  /* =======================================================
     AUTH + INITIAL LOAD
  ======================================================= */

  useEffect(() => {
    if (!loading && !user) {
      router.push("/login");
      return;
    }

    if (user) {
      fetchOrder();
    }
  }, [
    user,
    loading,
    router,
    fetchOrder,
  ]);

  /* =======================================================
     LIVE DRIVER LOCATION
  ======================================================= */

  useEffect(() => {
    if (!orderId) return;

    const channel =
      supabase.channel(
        orderLocationChannel(orderId)
      );

    channel
      .on(
        "broadcast",
        { event: "location" },
        (payload) => {
          const location =
            payload.payload as {
              lat: number;
              lng: number;
            };

          if (
            typeof location?.lat ===
              "number" &&
            typeof location?.lng ===
              "number"
          ) {
            setDriverPosition(
              location
            );
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(
        channel
      );
    };
  }, [orderId]);

  /* =======================================================
     POLLING FALLBACK
  ======================================================= */

  useEffect(() => {
    if (!orderId || !user) return;

    const interval =
      setInterval(
        fetchOrder,
        10000
      );

    return () =>
      clearInterval(interval);
  }, [
    fetchOrder,
    orderId,
    user,
  ]);

  /* =======================================================
     COPY TRACKING NUMBER
  ======================================================= */

  function copyTrackingNumber() {
    if (!order) return;

    navigator.clipboard
      .writeText(
        order.trackingNumber
      )
      .then(() => {
        setCopied(true);

        setTimeout(
          () =>
            setCopied(false),
          2000
        );
      })
      .catch(() => {
        setError(
          "Could not copy tracking number."
        );
      });
  }

  /* =======================================================
     LOADING / AUTH

     These returns are now AFTER ALL HOOKS.
  ======================================================= */

  if (loading || !user) {
    return null;
  }

  if (error && !order) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <p className="text-neutral-600">
          {error}
        </p>

        <Link
          href="/"
          className="mt-4 inline-block text-orange-600 underline"
        >
          Go home
        </Link>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8 text-neutral-500">
        Loading order...
      </div>
    );
  }

  /* =======================================================
     DASHBOARD
  ======================================================= */

  const dashboardHref =
    user.role === "admin"
      ? "/dashboard/admin"
      : user.role === "driver"
        ? "/dashboard/driver"
        : "/dashboard/customer";

  /* =======================================================
     SERVICE
  ======================================================= */

  const service =
    getServicePresentation(order);

  const ServiceIcon =
    service.icon;

  const internationalCargo =
    isInternationalCargo(order);

  const dhlExpress =
    isDhlExpress(order);

  /* =======================================================
     RENDER
  ======================================================= */

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      {/* ===================================================
          BACK
      =================================================== */}

      <Link
        href={dashboardHref}
        className="mb-4 inline-flex items-center gap-1 text-sm text-neutral-500 hover:text-neutral-800"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to dashboard
      </Link>

      {/* ===================================================
          HEADER
      =================================================== */}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-neutral-900">
            <Package className="h-6 w-6 text-orange-600" />

            {order.packageDescription}
          </h1>

          <button
            onClick={
              copyTrackingNumber
            }
            title="Copy tracking number"
            className="mt-1 flex items-center gap-1.5 font-mono text-sm font-semibold tracking-wide text-neutral-700 hover:text-orange-600"
          >
            #{order.trackingNumber}

            <Copy className="h-3.5 w-3.5" />

            {copied && (
              <span className="font-sans text-xs text-green-600">
                Copied!
              </span>
            )}
          </button>

          <p className="mt-1 text-sm text-neutral-500">
            {order.pickup.address},{" "}
            {order.pickup.city}

            {" → "}

            {order.dropoff.address},{" "}
            {order.dropoff.city}

            {isInternationalService(
              order
            )
              ? `, ${order.dropoff.country}`
              : ""}
          </p>
          {order.pickup.directions && (
            <p className="mt-1 text-sm text-neutral-600">
              Pickup directions: {order.pickup.directions}
            </p>
          )}
          {order.dropoff.directions && (
            <p className="mt-1 text-sm text-neutral-600">
              Delivery directions: {order.dropoff.directions}
            </p>
          )}
        </div>

        <div className="flex flex-col items-end gap-2">
          <StatusBadge
            status={order.status}
          />

          <Link
            href={`/orders/${order._id}/label`}
            className="inline-flex items-center gap-1.5 rounded-md border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-neutral-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Shipping label
          </Link>

          <span
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${service.badgeClass}`}
          >
            <ServiceIcon className="h-3.5 w-3.5" />

            {service.title}
          </span>
        </div>
      </div>

      {/* ===================================================
          INTERNATIONAL / DHL INFO
      =================================================== */}

      {(internationalCargo ||
        dhlExpress) && (
        <div
          className={`mt-5 rounded-lg border p-4 ${service.badgeClass}`}
        >
          <div className="flex items-start gap-3">
            <ServiceIcon
              className={`mt-0.5 h-5 w-5 ${service.iconClass}`}
            />

            <div>
              <p className="text-sm font-semibold">
                {service.title}
              </p>

              <p className="mt-0.5 text-xs opacity-80">
                {service.description}
              </p>

              {internationalCargo && (
                <p className="mt-2 text-xs leading-5">
                  Your cargo is tracked through
                  pickup, export processing,
                  international transit,
                  destination processing
                  and final delivery.
                </p>
              )}

              {dhlExpress && (
                <p className="mt-2 text-xs leading-5">
                  Your DHL Express shipment
                  is tracked through pickup,
                  facility processing,
                  transit, destination
                  processing and final
                  delivery.
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      <UkNigeriaInvoiceCard
        order={order}
        canPay={user.role === "customer"}
      />

      {/* ===================================================
          ORDER INFORMATION
      =================================================== */}

      <div className="mt-4 flex flex-wrap gap-4 text-sm text-neutral-600">
        <span
          className={`rounded-md px-2 py-1 text-xs font-medium ${service.badgeClass}`}
        >
          {
            SERVICE_TYPE_LABELS[
              order.serviceType
            ]
          }
        </span>

        <span className="flex items-center gap-1.5">
          <UserIcon className="h-4 w-4" />

          Sender:{" "}

          {order.senderName || order.senderPhone
            ? (() => {
                const senderName = order.senderName?.trim();
                const senderPhone = order.senderPhone?.trim();

                return `${senderName || "Sender"}${
                  senderPhone ? ` (${senderPhone})` : ""
                }${order.isAdminCreated ? " (walk-in)" : ""}`;
              })()
            : order.isAdminCreated && (order.recipientName || order.recipientPhone)
              ? `${order.recipientName || "Sender"}${
                  order.recipientPhone ? ` (${order.recipientPhone})` : ""
                }`
              : order.customer
                ? `${order.customer.name}${
                    order.customer.phone ? ` (${order.customer.phone})` : ""
                  }`
                : "Unknown"}
        </span>

        <span className="flex items-center gap-1.5">
          <UserIcon className="h-4 w-4" />

          Recipient:{" "}
          {order.recipientName}
          {order.recipientPhone ? ` (${order.recipientPhone})` : ""}
        </span>

        {order.driver && (
          <span className="flex items-center gap-1.5">
            <Truck className="h-4 w-4" />

            Driver:{" "}
            {order.driver.name} (
            {order.driver.phone})
          </span>
        )}
      </div>

      {/* ===================================================
          DHL TRACKING
      =================================================== */}

      {user.role === "admin" &&
        dhlExpress &&
        order.externalTrackingNumber && (
          <div className="mt-3 inline-block rounded-md border border-red-100 bg-red-50 px-3 py-2 text-xs text-red-700">
            <span className="font-medium">
              DHL tracking number
              (internal):
            </span>{" "}

            <span className="font-mono">
              {
                order.externalTrackingNumber
              }
            </span>

            {order.carrierName && (
              <span className="ml-2">
                Carrier:{" "}
                {order.carrierName}
              </span>
            )}
          </div>
        )}

      {/* ===================================================
          TIME
      =================================================== */}

      <div className="mt-4 flex flex-wrap gap-4 text-sm text-neutral-600">
        <span>
          Pickup time:{" "}
          {new Date(
            order.pickupTime
          ).toLocaleString()}
        </span>

        {order.eta && (
          <span>
            Estimated arrival:{" "}
            {new Date(
              order.eta
            ).toLocaleString()}
          </span>
        )}
      </div>

      {/* ===================================================
          CANCEL
      =================================================== */}

      {order.status !==
        "delivered" &&
        order.status !==
          "cancelled" && (
          <div className="mt-4">
            <button
              onClick={cancelOrder}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Cancel Order
            </button>

            {error && (
              <p className="mt-2 text-sm text-red-600">
                {error}
              </p>
            )}
          </div>
        )}

      {/* ===================================================
          MAP + CHAT
      =================================================== */}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {order.pickup.lat !== undefined &&
        order.pickup.lng !== undefined &&
        order.dropoff.lat !== undefined &&
        order.dropoff.lng !== undefined ? (
          <LiveMap
            pickup={{
              ...order.pickup,
              lat: order.pickup.lat!,
              lng: order.pickup.lng!,
            }}
            dropoff={{
              ...order.dropoff,
              lat: order.dropoff.lat!,
              lng: order.dropoff.lng!,
            }}
            driverPosition={driverPosition}
            locationHistory={order.locationHistory}
            isInternational={order.isInternational}
          />
        ) : (
          <p className="rounded-lg border border-neutral-200 p-4 text-sm text-neutral-600">
            A map pin is not available for this address. The manual address details are saved with the order.
          </p>
        )}

        <ChatBox
          orderId={order._id}
        />
      </div>

      {/* ===================================================
          PHOTOS
      =================================================== */}

      {(order.pickupPhotoUrl ||
        order.deliveryPhotoUrl) && (
        <div className="mt-6 rounded-lg border border-neutral-200 bg-white p-4">
          <h2 className="mb-4 text-sm font-semibold text-neutral-700">
            Package Photos
          </h2>

          <div className="grid gap-4 sm:grid-cols-2">
            {order.pickupPhotoUrl && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-neutral-500">
                  At pickup
                </p>

                <a
                  href={
                    order.pickupPhotoUrl
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <img
                    src={
                      order.pickupPhotoUrl
                    }
                    alt="Package at pickup"
                    className="h-auto w-full rounded-md border border-neutral-200 object-cover"
                  />
                </a>
              </div>
            )}

            {order.deliveryPhotoUrl && (
              <div>
                <p className="mb-1.5 text-xs font-medium text-neutral-500">
                  At delivery
                </p>

                <a
                  href={
                    order.deliveryPhotoUrl
                  }
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <img
                    src={
                      order.deliveryPhotoUrl
                    }
                    alt="Package at delivery"
                    className="h-auto w-full rounded-md border border-neutral-200 object-cover"
                  />
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ===================================================
          TRACKING TIMELINE
      =================================================== */}

      <div
        className={`mt-6 rounded-lg border bg-white p-4 ${
          internationalCargo
            ? "border-orange-200"
            : dhlExpress
              ? "border-red-200"
              : "border-neutral-200"
        }`}
      >
        {/* =================================================
            TIMELINE HEADER
        ================================================= */}

        <div className="mb-5 flex items-start gap-3">
          <div
            className={`rounded-lg p-2 ${
              internationalCargo
                ? "bg-orange-50"
                : dhlExpress
                  ? "bg-red-50"
                  : "bg-neutral-100"
            }`}
          >
            {internationalCargo ? (
              <Ship className="h-5 w-5 text-orange-600" />
            ) : dhlExpress ? (
              <Plane className="h-5 w-5 text-red-600" />
            ) : (
              <Truck className="h-5 w-5 text-orange-600" />
            )}
          </div>

          <div>
            <h2 className="text-sm font-semibold text-neutral-800">
              Tracking Timeline
            </h2>

            <p className="mt-0.5 text-xs text-neutral-500">
              {internationalCargo
                ? "International Cargo shipment progress"
                : dhlExpress
                  ? "DHL Express shipment progress"
                  : "Delivery progress"}
            </p>
          </div>
        </div>

        {/* =================================================
            NO HISTORY
        ================================================= */}

        {sortedStatusHistory.length ===
        0 ? (
          <div className="rounded-md border border-dashed border-neutral-200 p-6 text-center text-sm text-neutral-500">
            No tracking updates yet.
          </div>
        ) : (
          <ol
            className={`relative space-y-7 border-l-2 pl-6 ${
              internationalCargo
                ? "border-orange-100"
                : dhlExpress
                  ? "border-red-100"
                  : "border-neutral-200"
            }`}
          >
            {sortedStatusHistory.map(
              (history, index) => {
                const isLast =
                  index ===
                  sortedStatusHistory.length -
                    1;

                const stage =
                  getTimelineStage(
                    history.status,
                    order
                  );

                const customDescription =
                  typeof history.description ===
                    "string"
                    ? history.description.trim()
                    : "";

                const description =
                  customDescription ||
                  getTimelineDescription(
                    history.status,
                    order
                  );

                return (
                  <li
                    key={`${history.status}-${history.at}-${index}`}
                    className="relative"
                  >
                    <span
                      className={`absolute -left-[31px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-white ${
                        isLast
                          ? service.activeDotClass
                          : "bg-neutral-300"
                      }`}
                    >
                      {isLast && (
                        <span className="h-1.5 w-1.5 rounded-full bg-white" />
                      )}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-semibold ${
                          isLast
                            ? internationalCargo
                              ? "text-orange-700"
                              : dhlExpress
                                ? "text-red-700"
                                : "text-neutral-800"
                            : "text-neutral-700"
                        }`}
                      >
                        {stage}
                      </span>

                      <span className="text-xs text-neutral-400">
                        {new Date(
                          history.at
                        ).toLocaleString()}
                      </span>
                    </div>

                    <div className="mt-1.5">
                      <StatusBadge
                        status={
                          history.status
                        }
                      />
                    </div>

                    <p className="mt-2 text-sm leading-5 text-neutral-600">
                      {description}
                    </p>

                    {customDescription && (
                      <div
                        className={`mt-2 inline-flex rounded-md px-2 py-1 text-[11px] font-medium ${
                          internationalCargo
                            ? "bg-orange-50 text-orange-700"
                            : dhlExpress
                              ? "bg-red-50 text-red-700"
                              : "bg-neutral-100 text-neutral-600"
                        }`}
                      >
                        Shipment update
                      </div>
                    )}

                    {isLast &&
                      internationalCargo && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 px-2.5 py-1 text-xs font-medium text-orange-700">
                            <Globe2 className="h-3 w-3" />
                            International Cargo
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-full bg-neutral-50 px-2.5 py-1 text-xs font-medium text-neutral-600">
                            <Ship className="h-3 w-3" />
                            Cargo Shipment
                          </span>
                        </div>
                      )}

                    {isLast &&
                      dhlExpress && (
                        <div className="mt-3 flex flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                            <Globe2 className="h-3 w-3" />
                            International
                          </span>

                          <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                            <Plane className="h-3 w-3" />
                            DHL Express
                          </span>
                        </div>
                      )}
                  </li>
                );
              }
            )}
          </ol>
        )}

        {sortedInternationalHistory.length > 0 && (
          <div className="mt-6 rounded-lg border border-orange-200 bg-orange-50/50 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-orange-600" />
              <h3 className="text-sm font-semibold text-orange-800">
                International cargo history
              </h3>
            </div>

            <div className="space-y-3">
              {sortedInternationalHistory.map(
                (history, index) => (
                  <div
                    key={`${history.status}-${history.at}-${index}`}
                    className="rounded-md border border-orange-200 bg-white px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-orange-700">
                        {INTERNATIONAL_STATUS_LABELS[
                          history.status as keyof typeof INTERNATIONAL_STATUS_LABELS
                        ] || history.status}
                      </span>
                      <span className="text-[11px] text-orange-500">
                        {new Date(history.at).toLocaleString()}
                      </span>
                    </div>

                    {(history.description || history.status) && (
                      <p className="mt-1 text-xs leading-5 text-orange-700">
                        {history.description || history.status}
                      </p>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {sortedDhlHistory.length > 0 && (
          <div className="mt-6 rounded-lg border border-red-200 bg-red-50/50 p-4">
            <div className="mb-3 flex items-center gap-2">
              <Plane className="h-4 w-4 text-red-600" />
              <h3 className="text-sm font-semibold text-red-800">
                DHL Express history
              </h3>
            </div>

            <div className="space-y-3">
              {sortedDhlHistory.map(
                (history, index) => (
                  <div
                    key={`${history.status}-${history.at}-${index}`}
                    className="rounded-md border border-red-200 bg-white px-3 py-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-red-700">
                        {DHL_STATUS_LABELS[
                          history.status as keyof typeof DHL_STATUS_LABELS
                        ] || history.status}
                      </span>
                      <span className="text-[11px] text-red-500">
                        {new Date(history.at).toLocaleString()}
                      </span>
                    </div>

                    {(history.description || history.status) && (
                      <p className="mt-1 text-xs leading-5 text-red-700">
                        {history.description || history.status}
                      </p>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {/* =================================================
            INTERNATIONAL LEGEND
        ================================================= */}

        {internationalCargo && (
          <div className="mt-6 rounded-md border border-orange-100 bg-orange-50/50 p-3">
            <div className="flex items-start gap-2">
              <FileCheck className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />

              <div>
                <p className="text-xs font-semibold text-orange-800">
                  International Cargo
                </p>

                <p className="mt-1 text-xs leading-5 text-orange-700">
                  Cargo tracking includes
                  shipment receipt, export
                  documentation,
                  international transit,
                  destination processing
                  and final delivery.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* =================================================
            DHL LEGEND
        ================================================= */}

        {dhlExpress && (
          <div className="mt-6 rounded-md border border-red-100 bg-red-50/50 p-3">
            <div className="flex items-start gap-2">
              <Plane className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />

              <div>
                <p className="text-xs font-semibold text-red-800">
                  DHL Express
                </p>

                <p className="mt-1 text-xs leading-5 text-red-700">
                  DHL Express tracking includes
                  pickup, origin facility
                  processing, transit,
                  destination facility
                  processing and final
                  delivery.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}