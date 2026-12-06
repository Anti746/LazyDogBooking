// ─────────────────────────────────────────────────────────────────────────────
// Booking emails, sent from the business Gmail account (same address as the
// Surf Wala project — GMAIL_USER / GMAIL_APP_PASSWORD), labelled "BEACH STREET SURF CLUB".
//
//   1. Booking request  → customer: summary, full payment (100%), bank details, UPI QR
//   2. Booking request  → us (GMAIL_USER): heads-up that a booking is waiting
//   3. Booking confirmed (admin clicks Confirm) → customer
//   4. Waitlist: the day was full → customer is told they're on the waitlist
//      (nothing to pay); when a spot opens and the admin clicks "Offer spot",
//      the customer gets the payment email.
//
// Emails are best-effort: a failure is logged and reported back, but never
// undoes or blocks the booking itself. Every value from the customer is
// HTML-escaped before it goes into an email.
// ─────────────────────────────────────────────────────────────────────────────
import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import { DEFAULT_KIDS_AGE_LIMIT, isKid } from "@/lib/booking";
import { BANK_DETAILS, UPI_QR_IMAGE_URL } from "@/lib/payment";
import type { Participant } from "@/lib/types";
import { swimmingLabel, type KidsClubApplication } from "@/lib/kids-club";

export interface BookingEmailData {
  order_ref: string;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string;
  course_name: string;
  course_date: string; // YYYY-MM-DD
  course_time: string;
  participants: Participant[];
  price_per_person: number;
  subtotal: number;
  discount: number;
  total_price: number;
  /** The day was full — the booking is on the waitlist, nothing to pay yet. */
  waitlist?: boolean;
}

export type EmailResult = { ok: boolean; error?: string };

/** Public address of the site — used for the brand image in emails. */
const SITE_URL = (process.env.SITE_URL || "https://lazydogbooking.vercel.app").replace(/\/$/, "");

const FROM_NAME = "BEACH STREET SURF CLUB";

let cachedTransporter: Transporter | null = null;

function transporter(): Transporter | null {
  if (cachedTransporter) return cachedTransporter;
  const user = process.env.GMAIL_USER;
  const pass = process.env.GMAIL_APP_PASSWORD;
  if (!user || !pass) return null;
  cachedTransporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user, pass },
    // Fail fast: the customer is waiting on the booking screen.
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 15_000,
  });
  return cachedTransporter;
}

export function emailConfigured(): boolean {
  return !!process.env.GMAIL_USER && !!process.env.GMAIL_APP_PASSWORD;
}

async function send(to: string, subject: string, html: string, label: string): Promise<EmailResult> {
  const t = transporter();
  if (!t) {
    console.warn(`${label}: not sent — GMAIL_USER / GMAIL_APP_PASSWORD are not configured`);
    return { ok: false, error: "Email sending is not configured" };
  }
  let lastError = "Unknown email error";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await t.sendMail({ from: `"${FROM_NAME}" <${process.env.GMAIL_USER}>`, to, subject, html });
      return { ok: true };
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
      // Log the label only — never the recipient address or contents.
      console.error(`${label} attempt ${attempt}/3 failed: ${lastError}`);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 400 * attempt));
    }
  }
  return { ok: false, error: lastError };
}

// ── HTML helpers ─────────────────────────────────────────────────────────────

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const rs = (n: number) => `${n.toLocaleString("en-IN")} Rs`;

function prettyDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return isNaN(d.getTime()) ? ymd : d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

const C = { ink: "#14171A", soft: "#6B6A66", line: "#E4E2DC", bg: "#F8F7F4", accent: "#FF4D1C", accentBg: "#FFF4EE" };

function layout(title: string, body: string): string {
  return `<!DOCTYPE html><html><body style="margin:0;padding:24px 12px;background:${C.bg};">
  <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;background:#ffffff;border:1px solid ${C.line};border-radius:24px 0 24px 0;overflow:hidden;color:${C.ink};">
    <div style="padding:22px 24px;border-bottom:1px solid ${C.line};">
      <img src="${SITE_URL}/email-brand.png" width="320" alt="BEACH STREET SURF CLUB" style="display:block;width:320px;max-width:100%;height:auto;border:0;font-size:22px;font-weight:700;color:${C.ink};" />
      <div style="font-size:11px;letter-spacing:2px;text-transform:uppercase;color:${C.soft};margin-top:4px;">Goa · India — ${esc(title)}</div>
    </div>
    <div style="padding:24px;font-size:14px;line-height:1.6;">${body}</div>
    <div style="padding:16px 24px;border-top:1px solid ${C.line};font-size:11px;color:${C.soft};">BEACH STREET SURF CLUB · Goa, India</div>
  </div></body></html>`;
}

function priceLinesHtml(b: BookingEmailData): string {
  // Adults (12+) pay price_per_person; the rest of the subtotal is kids lessons.
  const adults = b.participants.filter((p) => !isKid(p.age, { kids_age_limit: DEFAULT_KIDS_AGE_LIMIT })).length;
  const kids = b.participants.length - adults;
  const adultPart = adults * b.price_per_person;
  const kidsPart = b.subtotal - adultPart;
  const line = (t: string) => `<div style="margin-top:4px;color:${C.soft};font-size:13px;">${t}</div>`;
  return `<div style="margin-top:6px;">${
    (adults > 0 ? line(`${adults} × Adult Lesson (${rs(b.price_per_person)}) = ${rs(adultPart)}`) : "") +
    (kids > 0 ? line(`${kids} × Kids Lesson (${rs(Math.round(kidsPart / kids))}) = ${rs(kidsPart)}`) : "")
  }</div>`;
}

function summaryHtml(b: BookingEmailData): string {
  const people = b.participants
    .map((p, i) => `<div style="color:${C.soft};font-size:13px;">Person ${i + 1} — ${p.gender === "male" ? "Male" : "Female"}, ${p.age} y, ${p.weight_kg} kg, ${p.swimmer ? "swimmer" : "non-swimmer"}</div>`)
    .join("");
  const discount = b.discount > 0
    ? `<div style="color:${C.accent};font-size:13px;">Group discount (10% off age ${DEFAULT_KIDS_AGE_LIMIT}+) −${rs(b.discount)}</div>`
    : "";
  return `<div style="border:1px solid ${C.line};border-radius:12px;background:${C.bg};padding:16px;margin:16px 0;">
    <div style="font-weight:700;font-size:15px;">Surf lesson</div>
    <div style="color:${C.soft};font-size:13px;margin-bottom:8px;">Ref #${esc(b.order_ref)}</div>
    <div style="font-size:14px;margin-bottom:8px;">${prettyDate(b.course_date)} · ${esc(b.course_time)}</div>
    ${people}
    ${priceLinesHtml(b)}
    ${discount}
    <div style="margin-top:6px;font-weight:700;font-size:15px;">Total: <span style="color:${C.accent};">${rs(b.total_price)}</span></div>
  </div>`;
}

function paymentHtml(b: BookingEmailData): string {
  const rows = BANK_DETAILS.map((d) => `<div><strong>${esc(d.label)}:</strong> ${esc(d.value)}</div>`).join("");
  return `<div style="background:${C.accentBg};border:1px solid ${C.accent};border-radius:12px;padding:14px 16px;margin-top:16px;font-size:14px;">
      Your booking is <strong>pending confirmation</strong> — please pay the <strong>full price (100%): ${rs(b.total_price)}</strong> to secure it.
      Please include your booking reference <strong>#${esc(b.order_ref)}</strong> with the payment.<br/>
      We'll confirm your booking as soon as the payment arrives.
    </div>
    <div style="border:1px solid ${C.line};border-radius:12px;padding:16px;margin-top:12px;font-size:13px;line-height:1.6;">
      <div style="font-weight:700;font-size:15px;margin-bottom:8px;">Payment details</div>
      ${rows}
      <div style="text-align:center;margin-top:16px;">
        <img src="${UPI_QR_IMAGE_URL}" alt="UPI payment QR code" width="260" style="display:block;width:260px;max-width:100%;height:auto;margin:0 auto;border:1px solid ${C.line};" />
        <div style="color:${C.soft};font-size:12px;margin-top:6px;">Scan to pay with any UPI app.</div>
      </div>
    </div>`;
}

// ── 1 + 2: booking request ───────────────────────────────────────────────────

/** `adminDashboardUrl` goes ONLY into the notification sent to us — never to the customer. */
export async function sendBookingRequestEmails(
  b: BookingEmailData,
  adminDashboardUrl?: string,
): Promise<{ customer: EmailResult; admin: EmailResult }> {
  if (b.waitlist) return sendWaitlistEmails(b, adminDashboardUrl);
  const customerHtml = layout(
    "Reservation request",
    `<p style="font-size:16px;margin-top:0;">Hi ${esc(b.customer_name)},</p>
     <p>Thanks for booking with BEACH STREET SURF CLUB! We've received your reservation request. Here's a summary:</p>
     ${summaryHtml(b)}
     ${paymentHtml(b)}
     <p style="margin-top:20px;">We'll send you another email as soon as your booking is confirmed.</p>
     <p>See you in the water!</p>
     <p style="color:${C.soft};font-size:12px;">This is an automated confirmation of your booking request, not a final confirmation.</p>`,
  );

  // Only what we need to act on — the full details are in the admin dashboard.
  const adminHtml = layout(
    "New reservation",
    `<p style="margin-top:0;">A new booking request is waiting for confirmation.</p>
     <p><strong>Customer:</strong> ${esc(b.customer_name)}<br/>
        <strong>Phone:</strong> ${esc(b.customer_phone)}<br/>
        <strong>Email:</strong> ${esc(b.customer_email ?? "—")}</p>
     ${summaryHtml(b)}
     <p>Confirm it in the admin dashboard once the full payment has arrived.</p>
     ${adminDashboardUrl ? `<p style="margin:20px 0 4px;"><a href="${esc(adminDashboardUrl)}" style="display:inline-block;background:${C.accent};color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;">Open admin dashboard →</a></p>
     <p style="color:${C.soft};font-size:12px;">${esc(adminDashboardUrl)}</p>` : ""}`,
  );

  const adminAddress = process.env.GMAIL_USER ?? "";
  const [customer, admin] = await Promise.all([
    b.customer_email
      ? send(b.customer_email, `BEACH STREET SURF CLUB reservation — request received (#${b.order_ref})`, customerHtml, "BOOKING REQUEST EMAIL")
      : Promise.resolve<EmailResult>({ ok: false, error: "No recipient email" }),
    adminAddress
      ? send(adminAddress, `New BEACH STREET SURF CLUB reservation #${b.order_ref} — ${b.course_date} ${b.course_time}`, adminHtml, "ADMIN NOTIFICATION EMAIL")
      : Promise.resolve<EmailResult>({ ok: false, error: "GMAIL_USER is not configured" }),
  ]);
  return { customer, admin };
}

// ── 4: waitlist ───────────────────────────────────────────────────────────────

function adminButtonHtml(url?: string): string {
  return url
    ? `<p style="margin:20px 0 4px;"><a href="${esc(url)}" style="display:inline-block;background:${C.accent};color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;">Open admin dashboard →</a></p>
     <p style="color:${C.soft};font-size:12px;">${esc(url)}</p>`
    : "";
}

async function sendWaitlistEmails(b: BookingEmailData, adminDashboardUrl?: string): Promise<{ customer: EmailResult; admin: EmailResult }> {
  const customerHtml = layout(
    "You're on the waitlist",
    `<p style="font-size:16px;margin-top:0;">Hi ${esc(b.customer_name)},</p>
     <p>Thanks for booking with BEACH STREET SURF CLUB! Unfortunately this day is already <strong>fully booked</strong>, so we've put you on our <strong>waitlist</strong>:</p>
     ${summaryHtml(b)}
     <div style="background:${C.accentBg};border:1px solid ${C.accent};border-radius:12px;padding:14px 16px;margin-top:16px;font-size:14px;">
       <strong>Please don't pay anything yet.</strong> As soon as a spot opens up for this day, we'll email you with the payment details.
     </div>
     <p style="margin-top:20px;">If your plans change, just reply to this email and we'll take you off the waitlist.</p>
     <p style="color:${C.soft};font-size:12px;">Being on the waitlist doesn't guarantee a spot.</p>`,
  );

  const adminHtml = layout(
    "New waitlist booking",
    `<p style="margin-top:0;">This day is full — a new booking was added to the <strong>waitlist</strong>. The customer hasn't been asked to pay.</p>
     <p><strong>Customer:</strong> ${esc(b.customer_name)}<br/>
        <strong>Phone:</strong> ${esc(b.customer_phone)}<br/>
        <strong>Email:</strong> ${esc(b.customer_email ?? "—")}</p>
     ${summaryHtml(b)}
     <p>If a spot opens up, click <strong>Offer spot</strong> in the admin dashboard — the customer then gets the payment email.</p>
     ${adminButtonHtml(adminDashboardUrl)}`,
  );

  const adminAddress = process.env.GMAIL_USER ?? "";
  const [customer, admin] = await Promise.all([
    b.customer_email
      ? send(b.customer_email, `BEACH STREET SURF CLUB — you're on the waitlist (#${b.order_ref})`, customerHtml, "WAITLIST EMAIL")
      : Promise.resolve<EmailResult>({ ok: false, error: "No recipient email" }),
    adminAddress
      ? send(adminAddress, `WAITLIST — BEACH STREET SURF CLUB #${b.order_ref} — ${b.course_date} ${b.course_time}`, adminHtml, "ADMIN WAITLIST EMAIL")
      : Promise.resolve<EmailResult>({ ok: false, error: "GMAIL_USER is not configured" }),
  ]);
  return { customer, admin };
}

/** A spot opened up and the admin offered it — the customer can now pay. */
export async function sendSpotAvailableEmail(b: BookingEmailData): Promise<EmailResult> {
  if (!b.customer_email) return { ok: false, error: "No recipient email" };
  const html = layout(
    "A spot is free for you",
    `<p style="font-size:16px;margin-top:0;">Hi ${esc(b.customer_name)},</p>
     <p>Good news — a spot has opened up and your place is now <strong>reserved</strong>:</p>
     ${summaryHtml(b)}
     ${paymentHtml(b)}
     <p style="margin-top:20px;">We'll send you another email as soon as your booking is confirmed.</p>
     <p>See you in the water!</p>`,
  );
  return send(b.customer_email, `BEACH STREET SURF CLUB — a spot is free for you (#${b.order_ref})`, html, "SPOT AVAILABLE EMAIL");
}

// ── 3: booking confirmed ─────────────────────────────────────────────────────

export async function sendBookingConfirmedEmail(b: BookingEmailData): Promise<EmailResult> {
  if (!b.customer_email) return { ok: false, error: "No recipient email" };
  const html = layout(
    "Reservation confirmed",
    `<p style="font-size:16px;margin-top:0;">Hi ${esc(b.customer_name)},</p>
     <p>Thank you for your payment — your reservation is now <strong>confirmed</strong>.</p>
     ${summaryHtml(b)}
     <p>Your booking is <strong>paid in full (${rs(b.total_price)})</strong> — nothing more to pay on the day.</p>
     <p>We look forward to seeing you in the water!</p>`,
  );
  return send(b.customer_email, `BEACH STREET SURF CLUB reservation confirmed (#${b.order_ref})`, html, "BOOKING CONFIRMED EMAIL");
}

// ── 5: Kids Club admission form → club (owner only) ──────────────────────────
// Sent to the club's Gmail (GMAIL_USER) — with a booking that includes
// children, or from the standalone /kids-club form. The owner calls the parent
// back on WhatsApp. Not stored anywhere else.

export async function sendKidsClubEmail(a: KidsClubApplication): Promise<EmailResult> {
  const to = process.env.GMAIL_USER ?? "";
  if (!to) return { ok: false, error: "GMAIL_USER is not configured" };
  const waLink = `https://wa.me/${a.whatsapp.replace(/\D/g, "")}`;
  const row = (label: string, value: string) =>
    `<tr><td style="padding:8px 0;color:${C.soft};font-size:13px;width:150px;vertical-align:top;">${label}</td><td style="padding:8px 0;font-weight:600;">${value}</td></tr>`;
  const childRows = a.children
    .map((c, i) =>
      row(a.children.length > 1 ? `Child ${i + 1}` : "Child", `${esc(c.name)}, ${c.age} years<br/><span style="font-weight:400;color:${C.soft};">${esc(swimmingLabel(c.swimming))}</span>`),
    )
    .join("");
  const bookingRow = a.booking
    ? row("Booking", `#${esc(a.booking.order_ref)} · ${esc(prettyDate(a.booking.course_date))} · ${esc(a.booking.course_time)}${a.booking.waitlist ? " · WAITLIST" : ""}`)
    : "";
  const html = layout(
    "Kids Club admission form",
    `<p style="margin-top:0;">A new <strong>Kids Club</strong> admission form has arrived${a.booking ? " with a booking" : ""}. Please call the parent back on WhatsApp.</p>
     <table style="width:100%;border-collapse:collapse;border-top:1px solid ${C.line};border-bottom:1px solid ${C.line};">
       ${bookingRow}
       ${row("Parent", `${esc(a.parent_first_name)} ${esc(a.parent_last_name)}`)}
       ${childRows}
       ${row("WhatsApp", esc(a.whatsapp))}
     </table>
     <p style="margin:20px 0 4px;"><a href="${esc(waLink)}" style="display:inline-block;background:#25D366;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:8px;">Open WhatsApp chat →</a></p>
     <p style="color:${C.soft};font-size:12px;">This form is not stored anywhere else — please delete this email when it's no longer needed.</p>`,
  );
  const names = a.children.map((c) => `${c.name} (${c.age} y)`).join(", ");
  const subject = a.booking
    ? `Kids Club admission — ${names} — booking #${a.booking.order_ref}`
    : `Kids Club admission — ${names} — parent ${a.parent_first_name} ${a.parent_last_name}`;
  return send(to, subject, html, "KIDS CLUB EMAIL");
}
