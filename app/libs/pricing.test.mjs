import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import ts from "typescript";

const loadModule = createRequire(import.meta.url);
loadModule.extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  });
  module._compile(compiled.outputText, filename);
};

const { getInterstateDeliveryPrice } = loadModule("./pricing.ts");
const Module = loadModule("node:module");
const resolveFilename = Module._resolveFilename;
const appDirectory = fileURLToPath(new URL("../", import.meta.url));
Module._resolveFilename = function (request, parent, isMain, options) {
  const resolvedRequest = request.startsWith("@/")
    ? resolve(appDirectory, request.slice(2))
    : request;
  return resolveFilename.call(this, resolvedRequest, parent, isMain, options);
};
const { calculateOrderPricing } = loadModule("./orderPricing.ts");
const { calculateDiscountAmount } = loadModule("./discounts.ts");
const { calculateUkToNigeriaInvoice } = loadModule("./ukNigeriaInvoice.ts");
const { isOperationalTime, operationalMinutesBetween } = loadModule(
  "./trackingReminderSchedule.ts"
);

test("returns the published interstate price for every listed destination", () => {
  const expectedRates = new Map([
    ["Oyo", 7500],
    ["Lagos", 8000],
    ["Ogun", 8000],
    ["Ekiti", 8000],
    ["Ondo", 8000],
    ["Osun", 8000],
    ["Abuja", 10500],
    ["Kwara", 10500],
    ["Niger", 12000],
    ["Benue", 12000],
    ["Nasarawa", 12000],
    ["Plateau", 12000],
    ["Kogi", 12000],
    ["Enugu", 10000],
    ["Anambra", 10000],
    ["Ebonyi", 10000],
    ["Imo", 10000],
    ["Abia", 10000],
    ["Akwa Ibom", 10000],
    ["Cross River", 10000],
    ["Bayelsa", 10000],
    ["Edo", 10000],
    ["Rivers", 10000],
    ["Delta", 10000],
  ]);

  for (const [state, expectedPrice] of expectedRates) {
    assert.equal(getInterstateDeliveryPrice(state), expectedPrice, state);
  }
});

test("normalizes common state and FCT spellings", () => {
  assert.equal(getInterstateDeliveryPrice(" OYO State "), 7500);
  assert.equal(getInterstateDeliveryPrice("Abuja (FCT)"), 10500);
  assert.equal(getInterstateDeliveryPrice("Federal Capital Territory"), 10500);
});

test("does not invent a rate for an unlisted state", () => {
  assert.equal(getInterstateDeliveryPrice("Kano"), undefined);
});

test("uses the destination-state rate for interstate orders", () => {
  const result = calculateOrderPricing({
    pickup: {
      address: "Pickup address",
      city: "Ibadan",
      country: "Nigeria",
      state: "Oyo",
    },
    dropoff: {
      address: "Delivery address",
      city: "Lagos",
      country: "Nigeria",
      state: "Lagos",
    },
    serviceType: "interstate",
    packageDescription: "Parcel",
    packageSize: "small",
    weightKg: 4,
    shippingSpeed: "standard",
  });

  assert.equal(result.price, 8000);
});

test("leaves unlisted interstate destinations unpriced for server validation", () => {
  const result = calculateOrderPricing({
    pickup: {
      address: "Pickup address",
      city: "Ibadan",
      country: "Nigeria",
      state: "Oyo",
    },
    dropoff: {
      address: "Delivery address",
      city: "Kano",
      country: "Nigeria",
      state: "Kano",
    },
    serviceType: "interstate",
    packageDescription: "Parcel",
    packageSize: "small",
    weightKg: 2,
    shippingSpeed: "standard",
  });

  assert.equal(result.price, undefined);
});

test("calculates fixed and percentage discounts without exceeding the delivery price", () => {
  assert.equal(calculateDiscountAmount(8000, "percentage", 15), 1200);
  assert.equal(calculateDiscountAmount(7500, "fixed", 10000), 7500);
  assert.equal(calculateDiscountAmount(7500, "percentage", 100), 7500);
});

test("calculates UK-to-Nigeria category charges and converts the final invoice to naira", () => {
  const invoice = calculateUkToNigeriaInvoice(
    {
      generalGoodsWeightKg: 2,
      phoneCount: 1,
      laptopCount: 1,
      ipadCount: 1,
    },
    2000
  );

  assert.equal(invoice.generalGoodsNaira, 39000);
  assert.equal(invoice.handlingFeeNaira, 0);
  assert.equal(invoice.phonesGbp, 30);
  assert.equal(invoice.laptopsGbp, 40);
  assert.equal(invoice.ipadsGbp, 40);
  assert.equal(invoice.totalGbp, 110);
  assert.equal(invoice.amountNaira, 259000);
});

test("does not charge handling when the shipment contains no general goods", () => {
  const invoice = calculateUkToNigeriaInvoice(
    {
      generalGoodsWeightKg: 0,
      phoneCount: 1,
      laptopCount: 0,
      ipadCount: 0,
    },
    2000
  );

  assert.equal(invoice.generalGoodsNaira, 0);
  assert.equal(invoice.handlingFeeNaira, 0);
  assert.equal(invoice.totalGbp, 30);
});

test("uses UK-to-Nigeria Naira weight tiers and overweight handling", () => {
  const fixed = {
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

  for (const [weight, expected] of Object.entries(fixed)) {
    const result = calculateUkToNigeriaInvoice(
      {
        generalGoodsWeightKg: Number(weight),
        phoneCount: 0,
        laptopCount: 0,
        ipadCount: 0,
      },
      1600
    );
    assert.equal(result.amountNaira, expected);
  }

  const tenKg = calculateUkToNigeriaInvoice(
    {
      generalGoodsWeightKg: 10,
      phoneCount: 0,
      laptopCount: 0,
      ipadCount: 0,
    },
    1600
  );
  assert.equal(tenKg.generalGoodsNaira, 100000);
  assert.equal(tenKg.handlingFeeNaira, 10000);
  assert.equal(tenKg.amountNaira, 110000);

  const elevenKg = calculateUkToNigeriaInvoice(
    {
      generalGoodsWeightKg: 11,
      phoneCount: 0,
      laptopCount: 0,
      ipadCount: 0,
    },
    1600
  );
  assert.equal(elevenKg.amountNaira, 119000);
});

test("counts only Monday through Saturday operational hours in Lagos", () => {
  const fridayOpen = new Date("2026-12-18T08:00:00.000Z");
  const fridayAfternoon = new Date("2026-12-18T13:00:00.000Z");
  assert.equal(operationalMinutesBetween(fridayOpen, fridayAfternoon), 300);
  assert.equal(isOperationalTime(fridayOpen), true);

  const sundayMorning = new Date("2026-12-20T08:00:00.000Z");
  const sundayAfternoon = new Date("2026-12-20T13:00:00.000Z");
  assert.equal(operationalMinutesBetween(sundayMorning, sundayAfternoon), 0);
  assert.equal(isOperationalTime(sundayMorning), false);
});

test("operational reminder elapsed time excludes overnight and Sunday hours", () => {
  const fridayFourPm = new Date("2026-12-18T15:00:00.000Z");
  const mondayElevenAm = new Date("2026-12-21T10:00:00.000Z");
  assert.equal(operationalMinutesBetween(fridayFourPm, mondayElevenAm), 660);
});
