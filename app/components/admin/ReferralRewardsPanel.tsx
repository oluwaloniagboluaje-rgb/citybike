"use client";

import { useCallback, useEffect, useState } from "react";

type ReferralReward = {
  _id: string;
  amountKobo: number;
  eligibleDeliveryCount: number;
  referrer?: { name?: string; email?: string };
  referredCustomer?: { name?: string; email?: string };
};

export default function ReferralRewardsPanel() {
  const [rewards, setRewards] = useState<ReferralReward[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/referrals");
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not load referral rewards.");
      setRewards(body.rewards);
      setError("");
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Could not load referral rewards.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // The request resolves before refresh updates component state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function review(rewardId: string, action: "approve" | "reject") {
    setReviewing(rewardId);
    setError("");
    try {
      const response = await fetch("/api/admin/referrals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rewardId, action }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not review this reward.");
      await refresh();
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : "Could not review this reward.");
    } finally {
      setReviewing("");
    }
  }

  return (
    <section className="mt-4 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-neutral-900">Referral rewards</h2>
          <p className="text-sm text-neutral-500">Verify qualifying deliveries before approving wallet credit.</p>
        </div>
        <button type="button" onClick={() => void refresh()} className="text-sm font-medium text-orange-700 hover:underline">
          Refresh
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}
      {loading ? (
        <p className="mt-3 text-sm text-neutral-500">Loading rewards…</p>
      ) : rewards.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-500">No referral rewards are awaiting review.</p>
      ) : (
        <ul className="mt-3 divide-y divide-neutral-100">
          {rewards.map((reward) => (
            <li key={reward._id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0 text-sm">
                <p className="font-medium text-neutral-800">
                  {reward.referrer?.name || reward.referrer?.email || "Referrer"} →{" "}
                  {reward.referredCustomer?.name || reward.referredCustomer?.email || "Customer"}
                </p>
                <p className="text-neutral-500">
                  {reward.eligibleDeliveryCount} eligible completed deliveries · ₦{(reward.amountKobo / 100).toLocaleString("en-NG")}
                </p>
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  disabled={Boolean(reviewing)}
                  onClick={() => void review(reward._id, "approve")}
                  className="rounded-md bg-green-700 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-60"
                >
                  {reviewing === reward._id ? "Saving…" : "Approve"}
                </button>
                <button
                  type="button"
                  disabled={Boolean(reviewing)}
                  onClick={() => void review(reward._id, "reject")}
                  className="rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium text-neutral-700 disabled:opacity-60"
                >
                  Reject
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
