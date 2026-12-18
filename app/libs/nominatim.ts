export interface NominatimResult {
  lat: string;
  lon: string;
  address?: {
    city?: string;
    town?: string;
    village?: string;
    municipality?: string;
    state?: string;
    country?: string;
    country_code?: string;
  };
}

let requestQueue: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

export async function searchNominatim(query: string): Promise<NominatimResult[]> {
  const params = new URLSearchParams({
    format: "jsonv2",
    addressdetails: "1",
    limit: "1",
    q: query,
  });
  const previousRequest = requestQueue;
  let releaseRequest: () => void = () => {};
  requestQueue = new Promise((resolve) => {
    releaseRequest = resolve;
  });
  await previousRequest;

  const delay = 1000 - (Date.now() - lastRequestAt);
  if (delay > 0) {
    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  let response: Response;
  try {
    response = await fetch(
      `https://nominatim.openstreetmap.org/search?${params.toString()}`,
      {
        headers: {
          "User-Agent": "CityBike Logistics (Citybikelogistics1@gmail.com)",
          Accept: "application/json",
        },
        next: { revalidate: 86400 },
      }
    );
  } finally {
    lastRequestAt = Date.now();
    releaseRequest();
  }

  if (!response.ok) {
    throw new Error(`Geocoding service returned status ${response.status}.`);
  }

  const results: unknown = await response.json();
  if (!Array.isArray(results)) {
    throw new Error("Geocoding service returned an invalid response.");
  }

  return results as NominatimResult[];
}
