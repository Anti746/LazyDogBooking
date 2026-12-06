// ─────────────────────────────────────────────────────────────────────────────
// Kids Club admission form — rules shared by the form page and the API.
// The form isn't a booking: it's only sent by email to the club, who then
// calls the parent on WhatsApp. Nothing is stored in the database.
// ─────────────────────────────────────────────────────────────────────────────

export const KIDS_CLUB_AGE_MIN = 3;
export const KIDS_CLUB_AGE_MAX = 16;

export const SWIMMING_ABILITIES = [
  { v: "none", label: "Can't swim yet" },
  { v: "basic", label: "Can swim a little" },
  { v: "confident", label: "Confident swimmer" },
] as const;
export type SwimmingAbility = (typeof SWIMMING_ABILITIES)[number]["v"];

export interface KidsClubApplication {
  parent_first_name: string;
  parent_last_name: string;
  child_name: string;
  child_age: number;
  swimming: SwimmingAbility;
  whatsapp: string;
}

export const swimmingLabel = (v: SwimmingAbility) => SWIMMING_ABILITIES.find((s) => s.v === v)?.label ?? v;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max + 1) : "");

/** Cleans and checks what the form sent. Returns the clean application or an error message. */
export function parseKidsClubApplication(body: unknown): KidsClubApplication | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const parent_first_name = text(b.parent_first_name, 60);
  const parent_last_name = text(b.parent_last_name, 60);
  const child_name = text(b.child_name, 80);
  const whatsapp = text(b.whatsapp, 30);
  const child_age = Number(b.child_age);
  const swimming = b.swimming as SwimmingAbility;

  if (!parent_first_name || !parent_last_name) return "Please enter the parent's first and last name.";
  if (parent_first_name.length > 60 || parent_last_name.length > 60) return "The parent's name is too long.";
  if (!child_name) return "Please enter the child's name.";
  if (child_name.length > 80) return "The child's name is too long.";
  if (!Number.isInteger(child_age) || child_age < KIDS_CLUB_AGE_MIN || child_age > KIDS_CLUB_AGE_MAX) return `The child's age must be ${KIDS_CLUB_AGE_MIN}–${KIDS_CLUB_AGE_MAX}.`;
  if (!SWIMMING_ABILITIES.some((s) => s.v === swimming)) return "Please choose the child's swimming ability.";
  const digits = whatsapp.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15 || !/^[+\d\s().-]+$/.test(whatsapp)) return "Please enter a valid WhatsApp number (with country code, e.g. +91…).";
  return { parent_first_name, parent_last_name, child_name, child_age, swimming, whatsapp };
}
