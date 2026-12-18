"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, Gift, Wallet } from "lucide-react";

type WalletTransaction = {
  type: string;
  status: string;
  amountKobo: number;
  reference: string;
  description: string;
  createdAt: string;
};

type ReferralReward = {
  _id: string;
  amountKobo: number;
  status: "pending" | "approved" | "rejected";
  referredCustomer?: { name?: string } | string;
};

type WalletData = {
  balanceKobo: number;
  transactions: WalletTransaction[];
};

type ReferralData = {
  referralCode: string;
  referrals: { name: string; completedDeliveries: number }[];
  rewards: ReferralReward[];
};

type WalletReferralSection = "wallet" | "referrals";

function formatNaira(kobo: number) {
  return `₦${(kobo / 100).toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export default function WalletReferralPanel({
  section,
}: {
  section: WalletReferralSection;
}) {
  const [wallet, setWallet] = useState<WalletData | null>(null);
  const [referrals, setReferrals] = useState<ReferralData | null>(null);
  const [amount, setAmount] = useState("1000");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    try {
      if (section === "wallet") {
        const response = await fetch("/api/wallet");
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load wallet.");
        setWallet(body);
      } else {
        const response = await fetch("/api/referrals");
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || "Could not load referrals.");
        setReferrals(body);
      }
      setError("");
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : section === "wallet"
            ? "Could not load wallet."
            : "Could not load referrals."
      );
    }
  }, [section]);

  useEffect(() => {
    // The request resolves before refresh updates component state.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function topUp(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setMessage("");
    setLoading(true);
    try {
      const response = await fetch("/api/wallet/top-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amountNaira: Number(amount) }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "Could not start wallet top-up.");
      window.location.assign(body.authorizationUrl);
    } catch (topUpError) {
      setError(topUpError instanceof Error ? topUpError.message : "Could not start wallet top-up.");
    } finally {
      setLoading(false);
    }
  }

  async function copyReferralLink() {
    if (!referrals) return;
    const url = `${window.location.origin}/register?ref=${encodeURIComponent(referrals.referralCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setMessage("Referral link copied.");
    } catch {
      setError("Could not copy the referral link. Please copy it from your browser address bar.");
    }
  }

  if ((section === "wallet" && !wallet) || (section === "referrals" && !referrals)) {
    return (
      <section
        id={section === "wallet" ? "wallet-referrals" : "refer-and-earn"}
        className="mt-6 rounded-xl border border-neutral-200 bg-white p-5 shadow-sm"
        aria-label={section === "wallet" ? "Delivery wallet" : "Refer and earn"}
      >
        <p className="text-sm text-neutral-500">
          {error
            ? section === "wallet"
              ? "Could not load wallet."
              : "Could not load referral details."
            : section === "wallet"
              ? "Loading wallet…"
              : "Loading referral details…"}
        </p>
        {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      </section>
    );
  }

  return (
    <section
      id={section === "wallet" ? "wallet-referrals" : "refer-and-earn"}
      className="mt-6 grid gap-4"
      aria-label={section === "wallet" ? "Delivery wallet" : "Refer and earn"}
    >
      {section === "wallet" && wallet && (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 text-neutral-700">
            <div className="flex items-center gap-2">
              <Wallet className="h-5 w-5 text-orange-600" />
              <h2 className="font-semibold">Delivery wallet</h2>
            </div>
            <button
              type="button"
              onClick={() => void refresh()}
              className="text-sm font-medium text-orange-700 hover:underline"
            >
              Refresh
            </button>
          </div>
          <p className="mt-3 text-3xl font-bold text-neutral-900">
            {formatNaira(wallet.balanceKobo)}
          </p>
          <p className="mt-1 text-sm text-neutral-500">
            Use your balance to pay for eligible deliveries.
          </p>
          <form onSubmit={topUp} className="mt-4 flex flex-wrap gap-2">
            <label className="sr-only" htmlFor="wallet-top-up-amount">
              Top-up amount in naira
            </label>
            <input
              id="wallet-top-up-amount"
              type="number"
              min="100"
              max="5000000"
              step="1"
              required
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              className="min-w-0 flex-1 rounded-lg border border-neutral-300 px-3 py-2 text-sm"
            />
            <button
              type="submit"
              disabled={loading}
              className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-60"
            >
              {loading ? "Opening Paystack…" : "Top up wallet"}
            </button>
          </form>
          <div className="mt-5">
            <h3 className="text-sm font-semibold text-neutral-800">
              Recent transactions
            </h3>
            {wallet.transactions.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-500">
                No wallet transactions yet.
              </p>
            ) : (
              <ul className="mt-2 divide-y divide-neutral-100">
                {wallet.transactions.slice(0, 5).map((transaction) => (
                  <li
                    key={transaction.reference}
                    className="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-neutral-800">
                        {transaction.description}
                      </p>
                      <p className="text-xs text-neutral-500">
                        {new Date(transaction.createdAt).toLocaleDateString()} ·{" "}
                        {transaction.status}
                      </p>
                    </div>
                    <span
                      className={
                        transaction.type === "delivery_payment"
                          ? "shrink-0 text-neutral-700"
                          : "shrink-0 font-medium text-green-700"
                      }
                    >
                      {transaction.type === "delivery_payment" ? "−" : "+"}
                      {formatNaira(transaction.amountKobo)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {section === "referrals" && referrals && (
        <div className="rounded-xl border border-neutral-200 bg-white p-5 shadow-sm">
          <div className="flex items-center gap-2 text-neutral-700">
            <Gift className="h-5 w-5 text-orange-600" />
            <h2 className="font-semibold">Refer &amp; earn</h2>
          </div>
          <p className="mt-2 text-sm text-neutral-600">
            Earn ₦5,000 delivery credit when a referred customer completes five
            paid, eligible deliveries.
          </p>
          <button
            type="button"
            onClick={copyReferralLink}
            className="mt-3 inline-flex max-w-full items-center gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm font-medium text-orange-800"
          >
            <Copy className="h-4 w-4 shrink-0" />
            Copy your referral link
          </button>
          <p className="mt-2 break-all text-xs text-neutral-500">
            {typeof window !== "undefined"
              ? `${window.location.origin}/register?ref=${referrals.referralCode}`
              : ""}
          </p>
          <div className="mt-4">
            <h3 className="text-sm font-semibold text-neutral-800">
              Referral progress
            </h3>
            {referrals.referrals.length === 0 ? (
              <p className="mt-2 text-sm text-neutral-500">
                No customers have joined from your link yet.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {referrals.referrals.map((referred, index) => (
                  <li
                    key={`${referred.name}-${index}`}
                    className="flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="truncate text-neutral-700">
                      {referred.name}
                    </span>
                    <span className="shrink-0 text-neutral-500">
                      {Math.min(referred.completedDeliveries, 5)}/5 deliveries
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {referrals.rewards.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold text-neutral-800">Rewards</h3>
              <ul className="mt-2 space-y-2">
                {referrals.rewards.map((reward) => (
                  <li
                    key={reward._id}
                    className="flex justify-between gap-3 text-sm"
                  >
                    <span className="text-neutral-700">
                      {formatNaira(reward.amountKobo)}
                    </span>
                    <span className="capitalize text-neutral-500">
                      {reward.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <p className="mt-3 text-xs text-neutral-500">
            Referral rewards are non-withdrawable and can only be used for
            deliveries.
          </p>
        </div>
      )}

      {(error || message) && (
        <p
          className={`text-sm ${error ? "text-red-600" : "text-green-700"}`}
          role={error ? "alert" : "status"}
        >
          {error || message}
        </p>
      )}
    </section>
  );
}
