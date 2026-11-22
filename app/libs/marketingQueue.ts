import { Client } from "@upstash/qstash";

export interface MarketingDispatch {
  campaignId: string;
  scheduledAt: number;
  batchNumber: number;
}

let qstashClient: Client | null = null;

function getQStashClient(): Client {
  const token = process.env.QSTASH_TOKEN;
  if (!token) {
    throw new Error(
      "Campaign delivery requires QSTASH_TOKEN. Set it in .env.local for local development or in your hosting environment."
    );
  }
  if (!qstashClient) qstashClient = new Client({ token });
  return qstashClient;
}

export function assertMarketingQueueConfigured(): void {
  getQStashClient();
  getMarketingDispatchUrl();

  const missingSigningKeys = [
    "QSTASH_CURRENT_SIGNING_KEY",
    "QSTASH_NEXT_SIGNING_KEY",
  ].filter((key) => !process.env[key]);
  if (missingSigningKeys.length) {
    throw new Error(
      `Campaign delivery requires ${missingSigningKeys.join(" and ")} for dispatch verification. Set them in .env.local for local development or in your hosting environment.`
    );
  }
}

export function getMarketingDispatchUrl(): string {
  const baseUrl = process.env.NEXT_PUBLIC_APP_URL;
  if (!baseUrl) {
    throw new Error(
      "Campaign delivery requires NEXT_PUBLIC_APP_URL. Set it to the app's public URL."
    );
  }
  const url = new URL("/api/marketing/dispatch", baseUrl);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("Campaign dispatch requires an HTTPS app URL (except localhost).");
  }
  return url.toString();
}

export async function publishMarketingDispatch(options: {
  dispatch: MarketingDispatch;
  notBefore?: Date;
  retry?: boolean;
}): Promise<void> {
  const { dispatch, notBefore, retry = false } = options;
  const retrySuffix = retry
    ? `-retry-${Math.floor(Date.now() / 60_000)}`
    : "";
  const deduplicationId =
    `citybike-${dispatch.campaignId}-${dispatch.scheduledAt}` +
    `-batch-${dispatch.batchNumber}${retrySuffix}`;

  await getQStashClient().publishJSON({
    url: getMarketingDispatchUrl(),
    body: dispatch,
    deduplicationId,
    ...(notBefore
      ? { notBefore: Math.ceil(notBefore.getTime() / 1000) }
      : {}),
  });
}
