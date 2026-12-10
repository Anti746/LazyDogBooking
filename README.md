# BEACH STREET SURF CLUB — booking system

Booking page for the **1 Day Surf Course**, lessons at 08:30 or 10:00:

- **Age 12 and over:** 3,000 Rs per person (adult price)
- **Kids under 12:** kids lesson, 2,000 Rs per child
- **Group discount:** 10% off the adult part when 3+ people aged 12+ book
  together (kids lessons don't count and aren't discounted)

Every participant — adult or child — answers the same questions (gender,
age, weight, swimmer / non-swimmer); the price follows automatically from the
age. Prices are editable in Admin → Settings. Next.js + Supabase (PostgreSQL).

- **Customer booking page**: `/`
- **Privacy Policy**: `/privacy`
- **Admin dashboard**: `/admin` — not linked anywhere, password-protected

---

## 1. Supabase setup

The connected Supabase integration provisions the project and injects its
credentials into the app. The schema is defined in
[`supabase/migrations/0001_init.sql`](supabase/migrations/0001_init.sql); the
nightly retention schedule is in
[`supabase/migrations/0002_retention_schedule.sql`](supabase/migrations/0002_retention_schedule.sql).

**Kids lesson price — run once:** Supabase → SQL Editor → paste and run
[`supabase/migrations/0003_kids_price.sql`](supabase/migrations/0003_kids_price.sql).
It adds the kids price (2,000 Rs, under 12) and updates `create_booking()`,
which re-checks every price in the database. Until it has run, bookings that
include a child under 12 are rejected (adult-only bookings keep working) and
the Vercel logs say which migration is missing. Safe to run more than once.

The current Supabase project is in `us-east-1` (United States). If your legal
or customer requirements mandate EU data residency, move to an EU-region
project before production; database encryption does not change the hosting
region. Review and sign the applicable Data Processing Agreements with
Supabase and the hosting provider.

## 2. Environment variables

v0 injects Supabase connection variables. The application uses the secret key
only in server-only code; never prefix it with `NEXT_PUBLIC_`, expose it to a
browser, or commit it. For other deployments, set these as server environment
variables. For local development, copy `.env.example` to `.env.local` and use
private values; **never commit real values**.

| Variable | What |
|---|---|
| `SUPABASE_URL` | Supabase project URL (the app can also use `NEXT_PUBLIC_SUPABASE_URL`) |
| `SUPABASE_SECRET_KEY` | Server-only key for database operations; legacy `SUPABASE_SERVICE_ROLE_KEY` is accepted as a fallback |
| `ADMIN_PASSWORD` | Unique admin password of at least 16 characters. Login stays disabled in every environment if missing or too short; there is no default password. |
| `SESSION_SECRET` | Independent random secret of at least 32 characters. Login stays disabled in every environment if missing or too short. |
| `GMAIL_USER` | Gmail address the booking emails are sent from — the same one as in the Surf Wala project. New-booking notifications also go to this address. |
| `GMAIL_APP_PASSWORD` | Google **App password** for that account (same as Surf Wala). |
| `WHATSAPP_ACCESS_TOKEN` | Optional — WhatsApp alerts. Permanent **System User** access token from Meta Business Settings (see *WhatsApp alerts* below). |
| `WHATSAPP_PHONE_NUMBER_ID` | Optional — the *Phone number ID* (not the phone number) of the WhatsApp Business number that sends the alerts. |
| `WHATSAPP_NOTIFY_TO` | Optional — your own WhatsApp number(s) that receive the alerts, international format, comma-separated (e.g. `+91 98765 43210`). |
| `PAYMENT_ACCOUNT_HOLDER`, `PAYMENT_BANK`, `PAYMENT_ACCOUNT_NUMBER`, `PAYMENT_IFSC`, `PAYMENT_ACCOUNT_TYPE`, `PAYMENT_SWIFT`, `PAYMENT_GSTIN` | Bank details shown to customers in the booking email (kept out of the code because the repository is public). Empty ones are left out. |
| `PAYMENT_UPI_QR_URL` | `https://` address of the UPI QR code image shown in the booking email. |

## 3. Before going live — checklist

- [ ] Fill in the controller's details (name, address, email, phone) in
      [`lib/legal.ts`](lib/legal.ts). Until then `/privacy` shows a red
      "Draft" warning.
- [ ] Strong `ADMIN_PASSWORD` set on the host.
- [ ] `GMAIL_USER` and `GMAIL_APP_PASSWORD` set on the host (same as Surf Wala).
- [ ] `PAYMENT_*` variables set on the host (bank details + UPI QR address), otherwise the booking email has no payment details.
- [ ] Confirm the Supabase region meets your residency requirements (currently `us-east-1`); DPA signed.
- [ ] Verify production `ADMIN_PASSWORD` (16+ characters) and independent `SESSION_SECRET` (32+ characters) are set.
- [ ] Have a lawyer check the liability waiver
      ([`lib/waiver.ts`](lib/waiver.ts)) and the privacy policy
      ([`app/privacy/page.tsx`](app/privacy/page.tsx)) — including India's
      Digital Personal Data Protection Act 2023, since the business is in
      India.

## Running locally

```bash
npm install
cp .env.example .env.local   # configure Supabase and admin secrets
npm run dev                  # http://localhost:3000
```

---

## How customer data is protected (GDPR)

| | |
|---|---|
| **No public database access** | The browser never receives the secret key. Every table has RLS enabled and no policies for public roles; `anon` and `authenticated` have no table access. A server-only Supabase secret key has explicit grants limited to the API's required reads, course/settings updates, reservation status updates and erasure. Booking creation is only through `create_booking()`, which checks the live price, validates totals, serializes capacity checks and writes atomically. |
| **Data minimisation** | Booker: name, phone, optional email. Participants: gender, age, weight, swim ability — no names. Notes field asks people *not* to write medical details. |
| **Storage limitation** | Bookings are deleted automatically 24 months after the lesson date (nightly job + every time the admin calendar loads). Change in `0001_init.sql` and `lib/legal.ts` together. |
| **Data subject rights** | Admin → **Customer data**: search by email, phone or booking reference → **Export (JSON)** for access requests, **Delete all** for erasure requests. Each booking in the calendar also has **Delete data**. |
| **Admin login** | Cookie holds a signed 8-hour session token (never the password); HttpOnly, SameSite=Strict, Secure; constant-time password check; 5 attempts per 15 min per IP. Production login fails closed unless a 16+ character admin password and independent 32+ character session secret are configured. |
| **No third parties in the browser** | Fonts are bundled (no Google Fonts), no analytics, no tracking cookies — so no cookie banner is needed. A strict Content-Security-Policy blocks anything loaded from other domains. |
| **Encryption** | HTTPS (HSTS) to the site, TLS to the database, Supabase encrypts data at rest. |
| **Waiver proof** | Each booking stores when the waiver was accepted and which version of the text was shown (`WAIVER_VERSION` in `lib/waiver.ts` — bump it whenever the wording changes). |
| **Overbooking** | `create_booking()` locks the day, checks the daily cap and inserts in one transaction, so simultaneous bookings can't exceed it. |

## Code map

- `lib/booking.ts` — time slots, allowed ranges, validation, price & discount
- `lib/db.ts` — every database query (server-only)
- `lib/waiver.ts` — waiver text and version
- `lib/legal.ts` — controller details, retention period
- `lib/auth.ts` — admin sessions
- `supabase/migrations/` — schema, permissions, functions, retention job

## Emails

Sent from `GMAIL_USER`, labelled "BEACH STREET SURF CLUB" (`lib/email.ts`):

1. **Booking request → customer**: summary, full payment (100%), bank details and
   the UPI QR code (set via the `PAYMENT_*` environment variables, see `.env.example`). Subject: *BEACH STREET SURF CLUB reservation —
   request received*.
2. **Booking request → you** (`GMAIL_USER`): new booking waiting for
   confirmation, with an **Open admin dashboard** button (admin login → the
   calendar on the booking's day). This link is only in your email, never in
   the customer's.
3. **Admin clicks Confirm → customer**: *BEACH STREET SURF CLUB reservation confirmed*.

If sending fails the booking is still saved; the customer's screen and the
admin calendar say so.

## WhatsApp alerts (new booking → your phone)

When a booking comes in, the server sends a WhatsApp message to the number(s)
in `WHATSAPP_NOTIFY_TO` through Meta's official **WhatsApp Cloud API**
(`lib/whatsapp.ts`). The message contains **no customer personal data** —
only the booking reference, date, time, head count and total — so Meta never
receives customers' names or contact details through it. It's best-effort:
if it fails, the booking is still saved and the email notification still
goes out. Until the three `WHATSAPP_*` variables are set, nothing is sent.

Cost: one *utility* template message per booking (roughly ₹0.11 in India at
the time of writing — check Meta's current rate card).

### One-time setup

1. **Meta app + WhatsApp:** developers.facebook.com → My Apps → Create app →
   *Business* type → add the **WhatsApp** product. Link it to your Meta
   Business account (business.facebook.com).
2. **Sending number:** WhatsApp → API Setup → add a phone number for the
   business. It must be a number that is **not** registered in the WhatsApp
   or WhatsApp Business app, and **different from the number that receives
   the alerts** (a number can't message itself). Copy its **Phone number ID**
   → `WHATSAPP_PHONE_NUMBER_ID`.
3. **Message template:** business.facebook.com → WhatsApp Manager → Message
   templates → Create template:
   - Category: **Utility** · Name: **`beach_street_new_booking`** · Language: **English**
   - Body (exactly, with these 5 variables):
     ```
     New BEACH STREET SURF CLUB booking {{1}}: {{2}} at {{3}}, {{4}} people, total {{5}} Rs. Please confirm it in the admin dashboard.
     ```
   - Sample values: `#LD-60FA770C`, `Sat, 5 Dec 2026`, `08:30`, `3`, `8,100`
   - Submit and wait until its status is **Approved** (usually minutes).
4. **Permanent access token:** Meta Business Settings → Users → System
   users → Add (role Admin) → *Assign assets* → your app (full control) and
   your WhatsApp account → **Generate new token** with the permissions
   `whatsapp_business_messaging` and `whatsapp_business_management`, expiry
   **Never**. → `WHATSAPP_ACCESS_TOKEN`. (The temporary token on the API
   Setup page expires after 24 hours — don't use it in production.)
5. Set `WHATSAPP_NOTIFY_TO` to your own number(s), then **Redeploy**.
6. Make a test booking. If no message arrives, Vercel → Logs → search for
   `WHATSAPP ALERT` — the line shows Meta's exact error.

Optional overrides: `WHATSAPP_TEMPLATE_NAME` (default `beach_street_new_booking`),
`WHATSAPP_TEMPLATE_LANGUAGE` (default `en`), `WHATSAPP_API_VERSION`
(default `v27.0`).
