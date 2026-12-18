import type { ServiceType, ShippingSpeed } from "@/models/order";
import {
  calculatePrice,
  getInterstateDeliveryPrice,
  haversineDistanceKm,
} from "@/libs/pricing";

export interface PricingLocation {
  address: string;
  city: string;
  country: string;
  state?: string;
  lat?: number;
  lng?: number;
}

export interface OrderPricingInput {
  pickup: PricingLocation;
  dropoff: PricingLocation;
  serviceType: ServiceType;
  packageDescription: string;
  packageSize: "small" | "medium" | "large";
  weightKg?: number;
  shippingSpeed: ShippingSpeed;
}

export interface OrderPricingResult {
  price?: number;
}

export function getEffectiveServiceType(
  serviceType: ServiceType,
  pickup: PricingLocation,
  dropoff: PricingLocation
): ServiceType {
  const countriesDiffer =
    pickup.country.trim().toLowerCase() !==
    dropoff.country.trim().toLowerCase();
  if (!countriesDiffer || serviceType === "dhl_express") {
    return serviceType;
  }
  return "international";
}

export function calculateOrderPricing(
  input: OrderPricingInput
): OrderPricingResult {
  const serviceType = getEffectiveServiceType(
    input.serviceType,
    input.pickup,
    input.dropoff
  );
  if (serviceType === "interstate") {
    return { price: getInterstateDeliveryPrice(input.dropoff.state ?? "") };
  }
  if (serviceType === "local") {
    return { price: undefined };
  }

  const hasCoordinates =
    typeof input.pickup.lat === "number" &&
    typeof input.pickup.lng === "number" &&
    typeof input.dropoff.lat === "number" &&
    typeof input.dropoff.lng === "number";
  const needsDistance =
    serviceType === "ecommerce" ||
    serviceType === "errand" ||
    serviceType === "corporate";

  if (needsDistance && !hasCoordinates) {
    return { price: undefined };
  }

  let distanceKm = 0;
  if (
    typeof input.pickup.lat === "number" &&
    typeof input.pickup.lng === "number" &&
    typeof input.dropoff.lat === "number" &&
    typeof input.dropoff.lng === "number"
  ) {
    distanceKm = haversineDistanceKm(
      input.pickup.lat,
      input.pickup.lng,
      input.dropoff.lat,
      input.dropoff.lng
    );
  }

  const originalAmount = calculatePrice({
    distanceKm,
    serviceType,
    packageSize: input.packageSize,
    weightKg: input.weightKg,
    pickupCountry: input.pickup.country,
    dropoffCountry: input.dropoff.country,
    packageDescription: input.packageDescription,
    shippingSpeed: input.shippingSpeed,
  });

  return { price: originalAmount };
}
