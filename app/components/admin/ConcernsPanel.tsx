"use client";

import { useCallback, useEffect, useState } from "react";

type AdminConcern = {
  _id: string;
  trackingNumber: string;
  category: string;
  details: string;
  imageUrls: string[];
  adminResponse?: string;
  status: "open" | "resolved";
  createdAt: string;
  customer?: { name?: string; email?: string };
};

export default function ConcernsPanel() {
  const [concerns, setConcerns] = useState<AdminConcern[]>([]);
  const [responses, setResponses] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/concerns", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || "Could not load customer concerns.");
      }
      setConcerns(body.concerns);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load customer concerns."
      );
    }
  }, []);

  useEffect(() => {
    // Load the admin's concern queue from the authenticated API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function updateConcern(
    concern: AdminConcern,
    update: { adminResponse?: string; status?: "open" | "resolved" }
  ) {
    setBusyId(concern._id);
    setError("");
    setNotice("");
    try {
      const response = await fetch(`/api/admin/concerns/${concern._id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(update),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || "Could not update this concern.");
      }
      setNotice(`Concern for #${concern.trackingNumber} updated.`);
      await refresh();
    } catch (updateError) {
      setError(
        updateError instanceof Error
          ? updateError.message
          : "Could not update this concern."
      );
    } finally {
      setBusyId("");
    }
  }

  return (
    <details className="mt-4 rounded-xl border border-neutral-200 bg-white shadow-sm">
      <summary className="cursor-pointer px-4 py-3 font-semibold text-neutral-900">
        Customer concerns
      </summary>
      <div className="border-t border-neutral-100 p-4">
        {error && <p className="mb-3 text-sm text-red-600" role="alert">{error}</p>}
        {notice && <p className="mb-3 text-sm text-green-700" role="status">{notice}</p>}
        {concerns.length === 0 ? (
          <p className="text-sm text-neutral-500">No customer concerns submitted.</p>
        ) : (
          <ul className="space-y-3">
            {concerns.map((concern) => (
              <li key={concern._id} className="rounded-lg border border-neutral-200 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-neutral-900">
                      #{concern.trackingNumber} · {concern.category}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {concern.customer?.name || "Customer"}
                      {concern.customer?.email ? ` · ${concern.customer.email}` : ""}
                      {" · "}{new Date(concern.createdAt).toLocaleString("en-NG")}
                    </p>
                  </div>
                  <span className="rounded-full bg-neutral-100 px-2.5 py-1 text-xs font-medium capitalize text-neutral-700">
                    {concern.status}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-neutral-700">
                  {concern.details}
                </p>
                {concern.imageUrls.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    {concern.imageUrls.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs font-semibold text-orange-700 underline"
                      >
                        View supporting image
                      </a>
                    ))}
                  </div>
                )}
                {concern.adminResponse && (
                  <p className="mt-2 rounded-md bg-orange-50 p-2 text-sm text-neutral-700">
                    Previous response: {concern.adminResponse}
                  </p>
                )}
                <label className="mt-3 block text-sm font-medium text-neutral-700">
                  Admin response
                  <textarea
                    rows={3}
                    maxLength={5000}
                    value={responses[concern._id] ?? concern.adminResponse ?? ""}
                    onChange={(event) =>
                      setResponses((current) => ({
                        ...current,
                        [concern._id]: event.target.value,
                      }))
                    }
                    className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
                  />
                </label>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyId === concern._id || !(responses[concern._id] ?? concern.adminResponse ?? "").trim()}
                    onClick={() =>
                      void updateConcern(concern, {
                        adminResponse: responses[concern._id] ?? concern.adminResponse,
                      })
                    }
                    className="rounded-md bg-orange-600 px-3 py-2 text-xs font-semibold text-white hover:bg-orange-500 disabled:opacity-50"
                  >
                    {busyId === concern._id ? "Saving..." : "Save response"}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === concern._id}
                    onClick={() =>
                      void updateConcern(concern, {
                        status: concern.status === "resolved" ? "open" : "resolved",
                      })
                    }
                    className="rounded-md border border-neutral-300 px-3 py-2 text-xs font-semibold text-neutral-700 disabled:opacity-50"
                  >
                    {concern.status === "resolved" ? "Reopen" : "Mark resolved"}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
