// ─────────────────────────────────────────────────────────────────────────────
// WhatsApp alert to the business when a new booking comes in — official Meta
// WhatsApp Cloud API, approved "utility" message template.
//
// Data protection: the message carries NO customer personal data (no name,
// phone or email) — only the booking reference, date, time, head count and
// total. The details stay in the admin dashboard, so Meta never receives
// customers' personal data through this alert.
//
// Best-effort: never blocks or undoes a booking. Does nothing until the
// WHATSAPP_* environment variables are set.
// ─────────────────────────────────────────────────────────────────────────────
import "server-only";

export interface WhatsAppBookingAlert {
  order_ref: string;
  /** Day was full — the booking went on the waitlist. */
  waitlist?: boolean;
  course_date: string; // YYYY-MM-DD
  course_time: string;
  number_of_people: number;
  total_price: number;
}

export type WhatsAppResult = { ok: boolean; sent: number; error?: string };

/** Defaults — must match the template you create in WhatsApp Manager (README). */
const DEFAULT_TEMPLATE = "beach_street_new_booking";
const DEFAULT_LANGUAGE = "en";
const DEFAULT_API_VERSION = "v27.0";

function config() {
  const token = process.env.WHATSAPP_ACCESS_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  // One or more owner numbers, international format, comma-separated.
  const recipients = (process.env.WHATSAPP_NOTIFY_TO ?? "")
    .split(",")
    .map((n) => n.replace(/[^\d]/g, ""))
    .filter((n) => n.length >= 8);
  if (!token || !phoneNumberId || recipients.length === 0) return null;
  return {
    token,
    phoneNumberId,
    recipients,
    template: process.env.WHATSAPP_TEMPLATE_NAME?.trim() || DEFAULT_TEMPLATE,
    language: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || DEFAULT_LANGUAGE,
    apiVersion: process.env.WHATSAPP_API_VERSION?.trim() || DEFAULT_API_VERSION,
  };
}

function prettyDate(ymd: string): string {
  const d = new Date(`${ymd}T00:00:00Z`);
  return isNaN(d.getTime()) ? ymd : d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

async function sendOne(cfg: NonNullable<ReturnType<typeof config>>, to: string, b: WhatsAppBookingAlert): Promise<string | null> {
  // Template body (5 parameters, in this order):
  // "New BEACH STREET SURF CLUB booking {{1}}: {{2}} at {{3}}, {{4}} people, total {{5}} Rs.
  //  Please confirm it in the admin dashboard."
  const params = [
    b.waitlist ? `#${b.order_ref} (WAITLIST — day is full)` : `#${b.order_ref}`,
    prettyDate(b.course_date),
    b.course_time,
    String(b.number_of_people),
    b.total_price.toLocaleString("en-IN"),
  ];
  const res = await fetch(`https://graph.facebook.com/${cfg.apiVersion}/${encodeURIComponent(cfg.phoneNumberId)}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: cfg.template,
        language: { code: cfg.language },
        components: [{ type: "body", parameters: params.map((text) => ({ type: "text", text })) }],
      },
    }),
    signal: AbortSignal.timeout(8_000),
    cache: "no-store",
  });
  if (res.ok) return null;
  // Meta's error message only — never log the token or the recipient number.
  const data = await res.json().catch(() => null);
  return `HTTP ${res.status}: ${data?.error?.message ?? "unknown error"}${data?.error?.code ? ` (code ${data.error.code})` : ""}`;
}

export function whatsappConfigured(): boolean {
  return config() !== null;
}

export async function sendNewBookingWhatsApp(b: WhatsAppBookingAlert): Promise<WhatsAppResult> {
  const cfg = config();
  if (!cfg) return { ok: false, sent: 0, error: "WhatsApp alerts are not configured" };

  const results = await Promise.all(
    cfg.recipients.map((to) =>
      sendOne(cfg, to, b).catch((err) => (err instanceof Error ? err.message : String(err))),
    ),
  );
  const errors = results.filter((r): r is string => r !== null);
  errors.forEach((e) => console.error(`WHATSAPP ALERT failed: ${e}`));
  const sent = results.length - errors.length;
  return { ok: errors.length === 0, sent, error: errors[0] };
}
