import { Resend } from "resend";

const RESEND_API_KEY = process.env.RESEND_API_KEY;
const RESEND_FROM_EMAIL = process.env.RESEND_FROM_EMAIL;

let resendClient: Resend | null = null;

export function getMarketingResendClient(): Resend {
  if (!RESEND_API_KEY || !RESEND_FROM_EMAIL) {
    throw new Error(
      "Marketing delivery requires RESEND_API_KEY and RESEND_FROM_EMAIL."
    );
  }
  if (!resendClient) resendClient = new Resend(RESEND_API_KEY);
  return resendClient;
}

export function assertMarketingBroadcastConfigured(): void {
  getMarketingResendClient();
  if (!process.env.RESEND_WEBHOOK_SECRET) {
    throw new Error(
      "Broadcast delivery requires RESEND_WEBHOOK_SECRET. Configure the Resend webhook for email events and contact.updated."
    );
  }
}

export async function syncMarketingContactConsent(options: {
  email: string;
  name: string;
  consented: boolean;
}): Promise<void> {
  const resend = getMarketingResendClient();
  const email = options.email.trim().toLowerCase();
  if (!email) return;

  const current = await resend.contacts.get({ email });
  if (current.error) {
    if (current.error.statusCode !== 404 || !options.consented) {
      if (current.error.statusCode === 404) return;
      throw new Error(`Could not check Resend contact status: ${current.error.message}`);
    }

    const [firstName, ...lastName] = options.name.trim().split(/\s+/);
    const created = await resend.contacts.create({
      email,
      firstName: firstName || undefined,
      lastName: lastName.join(" ") || undefined,
      unsubscribed: false,
    });
    if (created.error) {
      throw new Error(`Could not sync marketing contact: ${created.error.message}`);
    }
    return;
  }

  if (current.data.unsubscribed === !options.consented) return;
  const updated = await resend.contacts.update({
    id: current.data.id,
    unsubscribed: !options.consented,
  });
  if (updated.error) {
    throw new Error(`Could not sync marketing contact consent: ${updated.error.message}`);
  }
}
