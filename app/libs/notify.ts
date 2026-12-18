import twilio from "twilio";

const SENDCHAMP_API_KEY = process.env.SENDCHAMP_API_KEY;
const SENDCHAMP_SENDER_NAME = process.env.SENDCHAMP_SENDER_NAME || "Sendchamp";
const SENDCHAMP_SMS_ROUTE = process.env.SENDCHAMP_SMS_ROUTE || "dnd";
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_PHONE_NUMBER = process.env.TWILIO_PHONE_NUMBER;
const TWILIO_WHATSAPP_NUMBER = process.env.TWILIO_WHATSAPP_NUMBER;

const twilioClient =
  TWILIO_ACCOUNT_SID && TWILIO_AUTH_TOKEN
    ? twilio(TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN)
    : null;

function normalizePhoneNumber(to: string): string | null {
  let phone = to.trim();

  if (!phone) {
    return null;
  }

  phone = phone.replace(/^whatsapp:/i, "");
  phone = phone.replace(/[^\d+]/g, "");

  if (!phone) {
    return null;
  }

  if (phone.startsWith("00")) {
    phone = `+${phone.substring(2)}`;
  }

  if (!phone.startsWith("+")) {
    phone = `+${phone}`;
  }

  return phone;
}

export async function sendSms(
  to: string,
  body: string
): Promise<void> {
  const normalizedTo = normalizePhoneNumber(to);

  if (!normalizedTo) {
    console.warn("Could not normalize SMS recipient; skipping SMS send.");
    return;
  }

  if (!SENDCHAMP_API_KEY) {
    console.warn("Sendchamp SMS not configured; skipping message send.");
    return;
  }

  try {
    const response = await fetch("https://api.sendchamp.com/api/v1/sms/send", {
      method: "POST",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${SENDCHAMP_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        to: [normalizedTo.replace(/^\+/, "")],
        message: body,
        sender_name: SENDCHAMP_SENDER_NAME,
        route: SENDCHAMP_SMS_ROUTE,
      }),
      cache: "no-store",
    });

    if (!response.ok) {
      throw new Error(`Sendchamp returned HTTP ${response.status}`);
    }

    console.log(`SMS successfully sent to ${normalizedTo}`);
  } catch (err) {
    console.error(`sendSms failed for ${normalizedTo}`, err);
  }
}

export async function sendWhatsApp(
  to: string,
  body: string
): Promise<boolean> {
  const normalizedTo = normalizePhoneNumber(to);

  if (!normalizedTo) {
    console.warn("Could not normalize WhatsApp recipient; skipping WhatsApp send.");
    return false;
  }

  if (!twilioClient || !(TWILIO_WHATSAPP_NUMBER || TWILIO_PHONE_NUMBER)) {
    console.warn("Twilio WhatsApp not configured; skipping message send.");
    return false;
  }

  try {
    const whatsappFrom = TWILIO_WHATSAPP_NUMBER || TWILIO_PHONE_NUMBER || "";

    if (!whatsappFrom) {
      console.warn("Twilio WhatsApp sender not configured; skipping message send.");
      return false;
    }

    await twilioClient.messages.create({
      body,
      from: `whatsapp:${whatsappFrom.replace(/^whatsapp:/i, "")}`,
      to: `whatsapp:${normalizedTo.replace(/^whatsapp:/i, "")}`,
    });

    console.log(`WhatsApp successfully sent to ${normalizedTo}`);
    return true;
  } catch (err) {
    console.error(`sendWhatsApp failed for ${normalizedTo}`, err);
    return false;
  }
}

export default {
  sendSms,
  sendWhatsApp,
};
