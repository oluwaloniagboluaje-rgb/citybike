"use client";

import { useCallback, useEffect, useState } from "react";

type PromotionCode = {
  _id: string;
  code: string;
  discountType: "percentage" | "fixed";
  discountValue: number;
  expiresAt?: string;
  maxUses?: number;
  usageCount: number;
  isActive: boolean;
};

function formatDiscount(code: PromotionCode) {
  return code.discountType === "percentage"
    ? `${code.discountValue}% off`
    : `₦${code.discountValue.toLocaleString("en-NG")} off`;
}

export default function PromotionCodesPanel() {
  const [codes, setCodes] = useState<PromotionCode[]>([]);
  const [code, setCode] = useState("");
  const [discountType, setDiscountType] = useState<"percentage" | "fixed">("percentage");
  const [discountValue, setDiscountValue] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [maxUses, setMaxUses] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/promotion-codes");
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load promotional codes.");
      setCodes(body.codes);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load promotional codes.");
    }
  }, []);

  useEffect(() => {
    // Load the list from the authenticated admin API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function createCode(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/promotion-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: code.trim(),
          discountType,
          discountValue: Number(discountValue),
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : undefined,
          maxUses: maxUses ? Number(maxUses) : undefined,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not create promotional code.");
      setCode("");
      setDiscountValue("");
      setExpiresAt("");
      setMaxUses("");
      await refresh();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : "Could not create promotional code.");
    } finally {
      setBusy(false);
    }
  }

  async function setActive(promotion: PromotionCode, isActive: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/admin/promotion-codes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codeId: promotion._id, isActive }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not update promotional code.");
      await refresh();
    } catch (updateError) {
      setError(updateError instanceof Error ? updateError.message : "Could not update promotional code.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <details className="mt-4 rounded-xl border border-neutral-200 bg-white shadow-sm">
      <summary className="cursor-pointer px-4 py-3 font-semibold text-neutral-900">
        Promotional discount codes
      </summary>
      <div className="border-t border-neutral-100 p-4">
        <form onSubmit={createCode} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="text-sm font-medium text-neutral-700">
            Code
            <input
              required
              minLength={3}
              maxLength={24}
              pattern="[A-Za-z0-9_-]+"
              value={code}
              onChange={(event) => setCode(event.target.value.toUpperCase())}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
              placeholder="WELCOME10"
            />
          </label>
          <label className="text-sm font-medium text-neutral-700">
            Discount type
            <select
              value={discountType}
              onChange={(event) => setDiscountType(event.target.value as "percentage" | "fixed")}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            >
              <option value="percentage">Percentage</option>
              <option value="fixed">Fixed naira</option>
            </select>
          </label>
          <label className="text-sm font-medium text-neutral-700">
            {discountType === "percentage" ? "Percent off" : "Naira off"}
            <input
              required
              type="number"
              min={discountType === "percentage" ? "0.01" : "1"}
              max={discountType === "percentage" ? 100 : undefined}
              step={discountType === "percentage" ? "0.01" : "1"}
              value={discountValue}
              onChange={(event) => setDiscountValue(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            />
          </label>
          <label className="text-sm font-medium text-neutral-700">
            Expires (optional)
            <input
              type="datetime-local"
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            />
          </label>
          <label className="text-sm font-medium text-neutral-700">
            Max uses (optional)
            <input
              type="number"
              min="1"
              step="1"
              value={maxUses}
              onChange={(event) => setMaxUses(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60 sm:col-span-2 lg:col-span-5 lg:justify-self-start"
          >
            {busy ? "Saving…" : "Create discount code"}
          </button>
        </form>
        {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}

        <div className="mt-5">
          <h3 className="text-sm font-semibold text-neutral-800">Existing codes</h3>
          {codes.length === 0 ? (
            <p className="mt-2 text-sm text-neutral-500">No promotional codes yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-neutral-100">
              {codes.map((promotion) => {
                const expired = promotion.expiresAt
                  ? new Date(promotion.expiresAt) <= new Date()
                  : false;
                const exhausted = promotion.maxUses != null &&
                  promotion.usageCount >= promotion.maxUses;
                return (
                  <li key={promotion._id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                    <div>
                      <p className="font-semibold text-neutral-800">{promotion.code} · {formatDiscount(promotion)}</p>
                      <p className="text-xs text-neutral-500">
                        {promotion.usageCount}{promotion.maxUses ? ` / ${promotion.maxUses}` : ""} uses
                        {promotion.expiresAt ? ` · expires ${new Date(promotion.expiresAt).toLocaleString()}` : ""}
                        {expired ? " · expired" : ""}
                        {exhausted ? " · use limit reached" : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void setActive(promotion, !promotion.isActive)}
                      className="rounded-md border border-neutral-300 px-3 py-1.5 font-medium text-neutral-700 disabled:opacity-60"
                    >
                      {promotion.isActive ? "Deactivate" : "Activate"}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </details>
  );
}
