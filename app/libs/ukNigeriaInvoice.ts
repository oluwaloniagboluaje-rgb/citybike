export interface UkToNigeriaCategories {
  generalGoodsWeightKg: number;
  phoneCount: number;
  laptopCount: number;
  ipadCount: number;
}

const UK_TO_NIGERIA_FIXED_RATES_NAIRA: Record<number, number> = {
  1: 30000,
  2: 39000,
  3: 47000,
  4: 56000,
  5: 65000,
  6: 79000,
  7: 85000,
  8: 100000,
  9: 100000,
};

const UK_TO_NIGERIA_OVERWEIGHT_RATE_NAIRA = 9000;
const UK_TO_NIGERIA_OVERWEIGHT_HANDLING_FEE_NAIRA = 10000;
const UK_TO_NIGERIA_DEFAULT_POUND_TO_NAIRA = 1600;

export function calculateUkToNigeriaGeneralGoodsNaira(weightKg: number) {
  if (!Number.isFinite(weightKg) || weightKg < 0) {
    throw new Error("UK-to-Nigeria general goods weight must be non-negative.");
  }
  if (weightKg === 0) return { generalGoodsNaira: 0, handlingFeeNaira: 0 };

  const roundedWeightKg = Math.ceil(weightKg);
  if (roundedWeightKg < 10) {
    return {
      generalGoodsNaira: UK_TO_NIGERIA_FIXED_RATES_NAIRA[roundedWeightKg] ?? 0,
      handlingFeeNaira: 0,
    };
  }

  return {
    generalGoodsNaira:
      100000 +
      Math.max(0, roundedWeightKg - 10) *
        UK_TO_NIGERIA_OVERWEIGHT_RATE_NAIRA,
    handlingFeeNaira: UK_TO_NIGERIA_OVERWEIGHT_HANDLING_FEE_NAIRA,
  };
}

export function calculateUkToNigeriaGbpTotal(
  categories: UkToNigeriaCategories
) {
  const values = Object.values(categories);
  if (values.some((value) => !Number.isFinite(value) || value < 0)) {
    throw new Error("UK-to-Nigeria shipment quantities must be non-negative.");
  }

  const generalGoods = calculateUkToNigeriaGeneralGoodsNaira(
    categories.generalGoodsWeightKg
  );
  const phonesGbp = categories.phoneCount * 30;
  const laptopsGbp = categories.laptopCount * 40;
  const ipadsGbp = categories.ipadCount * 40;
  const totalGbp = phonesGbp + laptopsGbp + ipadsGbp;

  return {
    generalGoodsGbp: 0,
    handlingFeeGbp: 0,
    generalGoodsNaira: generalGoods.generalGoodsNaira,
    handlingFeeNaira: generalGoods.handlingFeeNaira,
    phonesGbp,
    laptopsGbp,
    ipadsGbp,
    totalGbp,
    totalNaira:
      generalGoods.generalGoodsNaira +
      generalGoods.handlingFeeNaira +
      totalGbp * UK_TO_NIGERIA_DEFAULT_POUND_TO_NAIRA,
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
  if (breakdown.generalGoodsNaira <= 0 && breakdown.totalGbp <= 0) {
    throw new Error("At least one UK-to-Nigeria shipping category is required.");
  }

  return {
    ...breakdown,
    exchangeRateNgnPerGbp,
    amountNaira: Math.round(
      breakdown.generalGoodsNaira +
        breakdown.handlingFeeNaira +
        breakdown.totalGbp * exchangeRateNgnPerGbp
    ),
    issuedAt: new Date(),
  };
}
