// ─────────────────────────────────────────────────────────────────────────────
// Payment details shown in the booking-request email.
// The full price (100%) is paid in advance to secure the booking.
//
// The details are NOT stored in the code (this repository is public). They are
// read from environment variables — set them in Vercel → Settings → Environment
// Variables (see .env.example). Empty ones are simply left out of the email.
// ─────────────────────────────────────────────────────────────────────────────
import "server-only";

const FIELDS: { label: string; env: string }[] = [
  { label: "Account holder", env: "PAYMENT_ACCOUNT_HOLDER" },
  { label: "Bank", env: "PAYMENT_BANK" },
  { label: "Account number", env: "PAYMENT_ACCOUNT_NUMBER" },
  { label: "IFSC", env: "PAYMENT_IFSC" },
  { label: "Account type", env: "PAYMENT_ACCOUNT_TYPE" },
  { label: "SWIFT", env: "PAYMENT_SWIFT" },
  { label: "GSTIN", env: "PAYMENT_GSTIN" },
];

/** Bank details for the email — only the fields that are set. */
export function getBankDetails(): { label: string; value: string }[] {
  return FIELDS.map(({ label, env }) => ({ label, value: (process.env[env] ?? "").trim() })).filter((d) => d.value);
}

/** Address of the UPI payment QR code image (must be https), or null if not set. */
export function getUpiQrImageUrl(): string | null {
  const url = (process.env.PAYMENT_UPI_QR_URL ?? "").trim();
  return /^https:\/\//i.test(url) ? url : null;
}
