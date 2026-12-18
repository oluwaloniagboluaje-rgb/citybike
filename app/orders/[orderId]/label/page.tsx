"use client";

import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import { useEffect, useState } from "react";
import { useAuth } from "@/context/AuthContext";
import { OrderClient, SERVICE_TYPE_LABELS } from "@/types";
import styles from "./ShippingLabel.module.css";

export default function ShippingLabelPage() {
  const { user, loading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const orderId = params?.orderId as string | undefined;
  const [order, setOrder] = useState<OrderClient | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (loading || !orderId) return;
    if (!user) {
      const next = `${window.location.pathname}${window.location.search}`;
      router.replace(`/login?next=${encodeURIComponent(next)}`);
      return;
    }

    let active = true;
    const loadOrder = async () => {
      try {
        const response = await fetch(`/api/orders/${orderId}`, {
          cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok) {
          throw new Error(body.error || "Could not load this shipment label.");
        }
        if (active) setOrder(body.order);
      } catch (loadError) {
        if (active) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load this shipment label."
          );
        }
      }
    };

    void loadOrder();
    return () => {
      active = false;
    };
  }, [loading, orderId, router, user]);

  if (!orderId) {
    return <main className={styles.page}><p className={styles.message}>Invalid order ID.</p></main>;
  }

  if (loading || (!order && !error)) {
    return <main className={styles.page}><p className={styles.message}>Loading shipping label…</p></main>;
  }

  if (error || !order) {
    return (
      <main className={styles.page}>
        <div className={styles.message}>
          <p>{error || "Shipment not found."}</p>
          <Link href="/dashboard/customer">Return to dashboard</Link>
        </div>
      </main>
    );
  }

  const senderName = order.senderName || order.customer?.name || "CityBike Customer";
  const senderPhone = order.senderPhone || order.customer?.phone || "";
  const senderEmail = order.senderEmail || order.customer?.email || "";

  return (
    <main className={styles.page}>
      <div className={styles.toolbar}>
        <Link href={`/orders/${order._id}`}>Back to order</Link>
        <button type="button" onClick={() => window.print()}>
          Print / Save as PDF
        </button>
      </div>

      <article className={styles.label} aria-label={`Shipping label for ${order.trackingNumber}`}>
        <header className={styles.header}>
          <Image
            src="/citybike-logo.jpeg"
            alt="CityBike Logistics"
            width={72}
            height={72}
            className={styles.logo}
            priority
          />
          <div className={styles.company}>
            <p className={styles.companyName}>CityBike Logistics</p>
            <p className={styles.labelType}>Shipping label</p>
          </div>
          <div className={styles.qr}>
            <QRCodeSVG value={order.trackingNumber} size={86} level="M" />
          </div>
        </header>

        <section className={styles.tracking}>
          <div>
            <p className={styles.trackingLabel}>Tracking ID</p>
            <p className={styles.trackingNumber}>{order.trackingNumber}</p>
            <p className={styles.partyDetails}>
              {SERVICE_TYPE_LABELS[order.serviceType]}
            </p>
          </div>
        </section>

        <section className={styles.parties}>
          <div className={styles.party}>
            <p className={styles.sectionLabel}>Sender</p>
            <p className={styles.partyName}>{senderName}</p>
            <p className={styles.partyDetails}>
              {senderPhone}
              {senderEmail ? <><br />{senderEmail}</> : null}
              <br />{order.pickup.address}, {order.pickup.city}
              {order.pickup.state ? `, ${order.pickup.state}` : ""}
              <br />{order.pickup.country}
            </p>
          </div>
          <div className={styles.party}>
            <p className={styles.sectionLabel}>Receiver</p>
            <p className={styles.partyName}>{order.recipientName}</p>
            <p className={styles.partyDetails}>
              {order.recipientPhone}
              {order.alternativePhone ? <><br />Alt: {order.alternativePhone}</> : null}
              {order.recipientEmail ? <><br />{order.recipientEmail}</> : null}
              <br />{order.dropoff.address}, {order.dropoff.city}
              {order.dropoff.state ? `, ${order.dropoff.state}` : ""}
              <br />{order.dropoff.country}
            </p>
          </div>
        </section>

        <section className={styles.shipment}>
          <p className={styles.sectionLabel}>Shipment details</p>
          <div className={styles.shipmentDetails}>
            <p><strong>Contents:</strong> {order.packageDescription}</p>
            <p><strong>Weight:</strong> {order.weightKg ? `${order.weightKg} kg` : "—"}</p>
            <p><strong>Size:</strong> {order.packageSize}</p>
            <p><strong>Status:</strong> {order.status.replace(/_/g, " ")}</p>
          </div>
        </section>

        <div className={styles.footer}>
          CityBike Logistics · Please keep this label visible on the shipment.
        </div>
      </article>
    </main>
  );
}
