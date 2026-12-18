export function calculateDiscountAmount(
  priceNaira: number,
  discountType: "percentage" | "fixed",
  discountValue: number
) {
  if (
    !Number.isSafeInteger(priceNaira) ||
    priceNaira < 0 ||
    !Number.isFinite(discountValue) ||
    discountValue <= 0 ||
    (discountType === "percentage" && discountValue > 100) ||
    (discountType === "fixed" && !Number.isSafeInteger(discountValue))
  ) {
    throw new Error("Invalid discount values.");
  }

  if (discountType === "percentage") {
    return Math.min(priceNaira, Math.floor((priceNaira * discountValue) / 100));
  }
  return Math.min(priceNaira, discountValue);
}
