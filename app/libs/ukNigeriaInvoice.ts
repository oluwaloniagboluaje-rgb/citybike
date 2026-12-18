export interface UkToNigeriaCategories {
  generalGoodsWeightKg: number;
  phoneCount: number;
  laptopCount: number;
  ipadCount: number;
}

export function calculateUkToNigeriaGbpTotal(
  categories: UkToNigeriaCategories
) {
  const values = Object.values(categories);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error("UK-to-Nigeria shipment quantities must be non-negative.");
  }

  const generalGoodsGbp = categories.generalGoodsWeightKg * 6.8;
  const handlingFeeGbp = categories.generalGoodsWeightKg > 0 ? 5 : 0;
  const phonesGbp = categories.phoneCount * 30;
  const laptopsGbp = categories.laptopCount * 40;
  const ipadsGbp = categories.ipadCount * 40;

  return {
    generalGoodsGbp,
    handlingFeeGbp,
    phonesGbp,
    laptopsGbp,
    ipadsGbp,
    totalGbp:
      generalGoodsGbp +
      handlingFeeGbp +
      phonesGbp +
      laptopsGbp +
      ipadsGbp,
  };
}

export function calculateUkToNigeriaInvoice(
  categories: UkToNigeriaCategories,
  exchangeRateNgnPerGbp: number
) {
  if (!Number.isFinite(exchangeRateNgnPerGbp) || exchangeRateNgnPerGbp <= 0) {
    throw new Error("Exchange rate must be a positive number.");
  }

  const breakdown = calculateUkToNigeriaGbpTotal(categories);
  if (breakdown.totalGbp <= 0) {
    throw new Error("At least one UK-to-Nigeria shipping category is required.");
  }

  return {
    ...breakdown,
    exchangeRateNgnPerGbp,
    amountNaira: Math.round(breakdown.totalGbp * exchangeRateNgnPerGbp),
    issuedAt: new Date(),
  };
}
