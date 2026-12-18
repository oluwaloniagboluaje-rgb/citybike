import { NextRequest, NextResponse } from "next/server";
import { searchNominatim, type NominatimResult } from "@/libs/nominatim";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const address = searchParams.get("address");
  const city = searchParams.get("city");
  const country = searchParams.get("country") || "Nigeria";

  if (!address || !city) {
    return NextResponse.json(
      { error: "Address and city are required." },
      { status: 400 }
    );
  }

  // Try several search formats
  const queries = [
    `${address}, ${city}, ${country}`,
    `${address}, ${country}`,
    `${city}, ${country}`,
  ];

  let results: NominatimResult[] = [];

  for (const query of queries) {
    try {
      results = await searchNominatim(query);
    } catch (error) {
      console.error("Geocode fetch failed", error);
      continue;
    }

    if (results.length > 0) {
      break;
    }
  }

  if (results.length === 0) {
    return NextResponse.json(
      {
        error:
          "Address could not be located. Please enter a nearby landmark or a more common address.",
      },
      { status: 404 }
    );
  }

  const lat = Number(results[0].lat);
  const lng = Number(results[0].lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
    return NextResponse.json(
      {
        error:
          "Address lookup returned invalid coordinates. Please verify the address and try again.",
      },
      { status: 500 }
    );
  }

  return NextResponse.json({ lat, lng });
}