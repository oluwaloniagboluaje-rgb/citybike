This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Customer email campaigns

Administrators can create and manage promotional emails at
`/dashboard/admin/campaigns`. The feature uses the existing MongoDB customer
and order records. Active customer accounts, including accounts created by an
administrator, are eligible by default; customers who unsubscribe are excluded.
Transactional emails continue to use the existing mailer.

Administrators can upload campaign images (JPG, PNG, GIF or WebP, up to 5 MB)
from a phone or computer. Uploads use the existing public `package-photos`
Supabase Storage bucket under `marketing-campaigns/`; that bucket must allow
the admin browser client to upload files and provide public image URLs.

Promotional campaigns use the Resend Broadcasts API when
`RESEND_WEBHOOK_SECRET` is configured; otherwise they fall back to Resend's
direct batch email API. Both modes require `RESEND_API_KEY` and
`RESEND_FROM_EMAIL`; test and campaign emails do not fall back to SMTP.
Configure `NEXT_PUBLIC_APP_URL` to the canonical HTTPS site URL.

Only active customers with `marketingConsent: true` and no recorded unsubscribe
are eligible in either delivery mode. Broadcast campaigns synchronize eligible
contacts to Resend, add them to a temporary campaign-specific segment, and use
Resend's `{{{RESEND_UNSUBSCRIBE_URL}}}` placeholder. The direct batch fallback
rechecks consent before each batch and includes a per-customer unsubscribe
link. Broadcast contact updates are synced back to customer consent records.
Temporary segments are removed after Broadcast delivery.

The Resend Marketing Free plan currently includes up to 1,000 contacts and 3
segments; Broadcast email volume is not capped by the number of emails, but
Broadcasts can only reach existing contacts. A campaign needs a temporary
segment while it is being prepared and sent, so campaigns will pause/fail
visibly if all segment slots are occupied. Confirm your account's actual
subscription and current limits on [Resend pricing](https://resend.com/pricing).
Marketing and transactional plans are separate; switching campaign delivery
does not change transactional email limits.

Scheduled campaigns and subsequent recipient batches are dispatched through
Upstash QStash. Create a QStash account, then add `QSTASH_TOKEN`,
`QSTASH_CURRENT_SIGNING_KEY`, and `QSTASH_NEXT_SIGNING_KEY` to the Vercel
project's environment variables. For local development, add the same settings
to `.env.local` and restart the dev server. The signing keys are available in
the QStash console; both are required to verify incoming dispatches. Set
`NEXT_PUBLIC_APP_URL` to the app's public URL (use your local app URL for local
development) before sending or scheduling campaigns.

QStash's Free plan supports delays up to 7 days and 1,000 messages per day.
For campaigns scheduled more than 7 days ahead (up to the existing one-year
campaign limit), select Upstash Pay-as-you-go. Its published rate is $1 per
100,000 messages, and retries and batch-continuation messages also count.
The app publishes one message per scheduled campaign and one per follow-up
batch. Check Upstash's current [QStash pricing](https://upstash.com/pricing/qstash)
and [delay limits](https://upstash.com/docs/qstash/features/delay) before
choosing a plan.

`vercel.json` keeps a once-daily Hobby-compatible call to
`/api/marketing/worker` as a recovery sweep for delayed or interrupted work.
It is not the campaign scheduler; QStash delivers scheduled campaigns at their
requested time. Set a strong `CRON_SECRET` in Vercel so the recovery endpoint
is protected. The same secret protects the hourly tracking-reminder cron at
`/api/cron/tracking-reminders`. It sends alerts Monday through Saturday,
09:00–17:00 Africa/Lagos, after an active order has gone five operational
hours without a tracking-status update; repeated reminders are spaced by at
least five operational hours. Admin dashboard popups work while the dashboard
is open. WhatsApp alerts require `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
and `TWILIO_WHATSAPP_NUMBER`; email alerts use the configured transactional
email provider.

For Broadcast delivery and webhook-based delivery/engagement statistics,
configure a Resend webhook to
`https://<your-site>/api/marketing/webhook` for `email.delivered`,
`email.bounced`, `email.failed`, `email.suppressed`, `email.opened`,
`email.clicked`, and `contact.updated`; then set its signing secret as
`RESEND_WEBHOOK_SECRET` in local and deployed environments. Without this
secret, campaigns can still send through the direct batch fallback, but
delivery and engagement event counts will not be available. Enable open and
click tracking for the sending domain in Resend to receive those engagement
events. QStash remains the only campaign scheduler; Resend's native Broadcast
scheduling is not used. These settings are separate from the existing
transactional email code.

## UK-to-Nigeria shipments and customer concerns

Customers can register UK-to-Nigeria shipments with general goods, phones,
laptops, and iPads in one booking without paying upfront. After an admin marks
the shipment as landed, an admin enters the current GBP-to-Naira rate to
generate and email the final invoice. Customers can open the order page from
that email to pay through the configured Paystack integration.

Customers can raise order-linked concerns from their dashboard; admins can
respond and resolve them in the admin dashboard. Optional image uploads use the
existing public `package-photos` Supabase Storage bucket under `concerns/`.

Customers can open the notification bell on their dashboard for wallet,
shipment, tracking, order-image, payment, referral, and complaint-response
updates. Each notification links to the related order or dashboard section.
Authenticated users can open an order and choose **Shipping label** to print
the 6 × 4 inch label or save it as a PDF; the QR code contains the tracking ID.

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
