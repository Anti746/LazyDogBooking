// ─────────────────────────────────────────────────────────────────────────────
// Kids Club admission form — rules shared by the pages and the API.
//
// It's filled in on the last page of a booking whenever the booking includes
// a child (under the kids age limit, 12) — and then it's required. For adults
// only it isn't shown at all. (There's also a standalone form at /kids-club.)
// The form is only emailed to the club, who calls the parent on WhatsApp;
// nothing from it is stored in the database.
// ─────────────────────────────────────────────────────────────────────────────

export const KIDS_CLUB_AGE_MIN = 3;
export const KIDS_CLUB_AGE_MAX = 16;

export const SWIMMING_ABILITIES = [
  { v: "none", label: "Can't swim yet" },
  { v: "basic", label: "Can swim a little" },
  { v: "confident", label: "Confident swimmer" },
] as const;
export type SwimmingAbility = (typeof SWIMMING_ABILITIES)[number]["v"];

export interface KidsClubChild {
  name: string;
  age: number;
  swimming: SwimmingAbility;
}

export interface KidsClubApplication {
  parent_first_name: string;
  parent_last_name: string;
  whatsapp: string;
  children: KidsClubChild[];
  /** Set when the form came with a booking. */
  booking?: { order_ref: string; course_date: string; course_time: string; waitlist: boolean };
}

/** What the booking page sends along with the booking. */
export interface BookingKidsClubInput {
  parent_first_name: string;
  parent_last_name: string;
  /** One per child, in the order the children appear among the participants. */
  children: { name: string; swimming: SwimmingAbility | null }[];
}

export const swimmingLabel = (v: SwimmingAbility) => SWIMMING_ABILITIES.find((s) => s.v === v)?.label ?? v;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max + 1) : "");
const isSwimming = (v: unknown): v is SwimmingAbility => SWIMMING_ABILITIES.some((s) => s.v === v);

function checkParent(first: string, last: string): string | null {
  if (!first || !last) return "Kids Club: please enter the parent's first and last name.";
  if (first.length > 60 || last.length > 60) return "Kids Club: the parent's name is too long.";
  return null;
}

function checkWhatsapp(whatsapp: string): string | null {
  const digits = whatsapp.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 15 || !/^[+\d\s().-]+$/.test(whatsapp)) return "Please enter a valid WhatsApp number (with country code, e.g. +91…).";
  return null;
}

/** Standalone /kids-club form (one child). Returns the clean application or an error message. */
export function parseKidsClubApplication(body: unknown): KidsClubApplication | string {
  const b = (body ?? {}) as Record<string, unknown>;
  const parent_first_name = text(b.parent_first_name, 60);
  const parent_last_name = text(b.parent_last_name, 60);
  const child_name = text(b.child_name, 80);
  const whatsapp = text(b.whatsapp, 30);
  const child_age = Number(b.child_age);

  const parentError = checkParent(parent_first_name, parent_last_name);
  if (parentError) return parentError.replace("Kids Club: p", "P");
  if (!child_name) return "Please enter the child's name.";
  if (child_name.length > 80) return "The child's name is too long.";
  if (!Number.isInteger(child_age) || child_age < KIDS_CLUB_AGE_MIN || child_age > KIDS_CLUB_AGE_MAX) return `The child's age must be ${KIDS_CLUB_AGE_MIN}–${KIDS_CLUB_AGE_MAX}.`;
  if (!isSwimming(b.swimming)) return "Please choose the child's swimming ability.";
  const waError = checkWhatsapp(whatsapp);
  if (waError) return waError;
  return { parent_first_name, parent_last_name, whatsapp, children: [{ name: child_name, age: child_age, swimming: b.swimming }] };
}

/** The form sent with a booking. `kidAges` are the ages of the booking's
 *  children (in participant order); the WhatsApp number is the booking's phone. */
export function parseBookingKidsClub(raw: unknown, kidAges: number[], whatsapp: string): KidsClubApplication | string {
  const b = (raw ?? {}) as Record<string, unknown>;
  const parent_first_name = text(b.parent_first_name, 60);
  const parent_last_name = text(b.parent_last_name, 60);
  const parentError = checkParent(parent_first_name, parent_last_name);
  if (parentError) return parentError;
  const list = Array.isArray(b.children) ? b.children : [];
  if (list.length !== kidAges.length) return "Kids Club: please fill in the admission form for every child.";
  const children: KidsClubChild[] = [];
  for (let i = 0; i < kidAges.length; i++) {
    const c = (list[i] ?? {}) as Record<string, unknown>;
    const name = text(c.name, 80);
    if (!name) return `Kids Club: please enter the name of child ${i + 1}.`;
    if (name.length > 80) return `Kids Club: the name of child ${i + 1} is too long.`;
    if (!isSwimming(c.swimming)) return `Kids Club: please choose the swimming ability of ${name}.`;
    children.push({ name, age: kidAges[i], swimming: c.swimming });
  }
  return { parent_first_name, parent_last_name, whatsapp, children };
}
