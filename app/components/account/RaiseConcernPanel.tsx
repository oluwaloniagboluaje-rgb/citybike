"use client";

import { useCallback, useEffect, useState } from "react";
import { CONCERN_CATEGORIES } from "@/libs/concernCategories";
import { uploadConcernImage } from "@/libs/uploadConcernImage";

type CustomerConcern = {
  _id: string;
  trackingNumber: string;
  category: string;
  details: string;
  imageUrls: string[];
  adminResponse?: string;
  status: "open" | "resolved";
  createdAt: string;
};

export default function RaiseConcernPanel() {
  const [concerns, setConcerns] = useState<CustomerConcern[]>([]);
  const [orderIdentifier, setOrderIdentifier] = useState("");
  const [category, setCategory] = useState<(typeof CONCERN_CATEGORIES)[number]>(
    CONCERN_CATEGORIES[0]
  );
  const [details, setDetails] = useState("");
  const [images, setImages] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const refresh = useCallback(async () => {
    try {
      const response = await fetch("/api/concerns", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || "Could not load your concerns.");
      }
      setConcerns(body.concerns);
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load your concerns."
      );
    }
  }, []);

  useEffect(() => {
    // Load the customer's existing concerns from the authenticated API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function submitConcern(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (images.length > 5) {
        throw new Error("You can attach up to five supporting images.");
      }
      const imageUrls = await Promise.all(
        images.map((image) => uploadConcernImage(image))
      );
      const response = await fetch("/api/concerns", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderIdentifier: orderIdentifier.trim(),
          category,
          details: details.trim(),
          imageUrls,
        }),
      });
      const body = await response.json();
      if (!response.ok) {
        throw new Error(body.error || "Could not submit your concern.");
      }
      setOrderIdentifier("");
      setDetails("");
      setImages([]);
      setNotice("Your concern has been sent to our team.");
      await refresh();
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Could not submit your concern."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section id="concerns" className="mt-5 rounded-xl border border-neutral-200 bg-white p-4 shadow-sm">
      <h2 className="text-lg font-semibold text-neutral-900">Raise a concern</h2>
      <p className="mt-1 text-sm text-neutral-600">
        Share the order ID or tracking number and our team will follow up.
      </p>

      <form onSubmit={submitConcern} className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-medium text-neutral-700">
            Order ID or tracking number
            <input
              required
              maxLength={100}
              value={orderIdentifier}
              onChange={(event) => setOrderIdentifier(event.target.value)}
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
              placeholder="e.g. CB-123456"
            />
          </label>
          <label className="text-sm font-medium text-neutral-700">
            Concern
            <select
              value={category}
              onChange={(event) =>
                setCategory(event.target.value as (typeof CONCERN_CATEGORIES)[number])
              }
              className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            >
              {CONCERN_CATEGORIES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="block text-sm font-medium text-neutral-700">
          Full details
          <textarea
            required
            minLength={10}
            maxLength={5000}
            rows={4}
            value={details}
            onChange={(event) => setDetails(event.target.value)}
            className="mt-1 w-full rounded-md border border-neutral-300 px-3 py-2"
            placeholder="Describe what happened and how we can help."
          />
        </label>
        <label className="block text-sm font-medium text-neutral-700">
          Supporting images (optional, up to 5; 5 MB each)
          <input
            type="file"
            accept="image/*"
            multiple
            onChange={(event) =>
              setImages(Array.from(event.target.files ?? []).slice(0, 6))
            }
            className="mt-1 block w-full text-sm"
          />
          {images.length > 0 && (
            <span className="mt-1 block text-xs text-neutral-500">
              {images.length} image{images.length === 1 ? "" : "s"} selected
            </span>
          )}
        </label>
        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}
        {notice && <p className="text-sm text-green-700" role="status">{notice}</p>}
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-orange-600 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-500 disabled:opacity-60"
        >
          {busy ? "Submitting..." : "Submit concern"}
        </button>
      </form>

      <div className="mt-6 border-t border-neutral-100 pt-4">
        <h3 className="font-semibold text-neutral-900">Your concerns</h3>
        {concerns.length === 0 ? (
          <p className="mt-2 text-sm text-neutral-500">No concerns submitted.</p>
        ) : (
          <ul className="mt-2 space-y-3">
            {concerns.map((concern) => (
              <li key={concern._id} className="rounded-lg bg-neutral-50 p-3">
                <div className="flex flex-wrap justify-between gap-2">
                  <p className="text-sm font-semibold text-neutral-800">
                    #{concern.trackingNumber} · {concern.category}
                  </p>
                  <span className="text-xs font-medium capitalize text-neutral-500">
                    {concern.status}
                  </span>
                </div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-600">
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
                        className="text-xs font-medium text-orange-700 underline"
                      >
                        Supporting image
                      </a>
                    ))}
                  </div>
                )}
                {concern.adminResponse && (
                  <div className="mt-3 rounded-md border-l-2 border-orange-500 bg-white p-3">
                    <p className="text-xs font-semibold text-neutral-700">CityBike response</p>
                    <p className="mt-1 whitespace-pre-wrap text-sm text-neutral-600">
                      {concern.adminResponse}
                    </p>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
