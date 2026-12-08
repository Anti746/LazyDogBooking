// ─────────────────────────────────────────────────────────────────────────────
// Booking rules shared by the booking page and the API, so both sides always
// agree: time slots, allowed ranges, participant validation and the price.
// ─────────────────────────────────────────────────────────────────────────────

import type { Participant } from "@/lib/types";

/** The only two lesson start times. */
export const TIME_SLOTS = ["08:30", "10:00"] as const;

// ── Goa time ─────────────────────────────────────────────────────────────────
// Lessons happen in Goa, so "today" and "has the lesson started yet" are
// always decided in India time (IST, UTC+5:30) — whatever the customer's own
// phone, the server or the database think the time is.
export const GOA_TIME_ZONE = "Asia/Kolkata";

/** Today's date in Goa (YYYY-MM-DD) and the minutes since midnight there. */
export function goaNow(now: Date = new Date()): { date: string; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: GOA_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(now).map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** A YYYY-MM-DD date plus n days (calendar arithmetic, no time zones involved). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const slotMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** Can this lesson still be booked? Yes for any later day, and on the day
 *  itself until the lesson starts (Goa time). */
export function slotStillOpen(date: string, time: string, now: Date = new Date()): boolean {
  const goa = goaNow(now);
  if (date !== goa.date) return date > goa.date;
  return slotMinutes(time) > goa.minutes;
}

export const AGE_MIN = 5;
export const AGE_MAX = 80;
export const WEIGHT_MIN = 15;
export const WEIGHT_MAX = 150;
export const MAX_PEOPLE_PER_BOOKING = 8;

/** Returns an error message for the first invalid participant, or null. */
export function validateParticipants(list: unknown): string | null {
  if (!Array.isArray(list) || list.length === 0) return "Add at least one person.";
  if (list.length > MAX_PEOPLE_PER_BOOKING) return `At most ${MAX_PEOPLE_PER_BOOKING} people per booking.`;
  for (let i = 0; i < list.length; i++) {
    const p = list[i] as Partial<Participant>;
    const n = i + 1;
    if (p.gender !== "male" && p.gender !== "female") return `Person ${n}: please choose a gender.`;
    if (typeof p.age !== "number" || !Number.isInteger(p.age) || p.age < AGE_MIN || p.age > AGE_MAX) return `Person ${n}: age must be ${AGE_MIN}–${AGE_MAX}.`;
    if (typeof p.weight_kg !== "number" || !Number.isInteger(p.weight_kg) || p.weight_kg < WEIGHT_MIN || p.weight_kg > WEIGHT_MAX) return `Person ${n}: weight must be ${WEIGHT_MIN}–${WEIGHT_MAX} kg.`;
    if (typeof p.swimmer !== "boolean") return `Person ${n}: please say whether they can swim.`;
  }
  return null;
}

/** Room number at Beach Street. null = not staying there.
 *  Returns the clean value, or an error message string wrapped in { error }. */
export const ROOM_MAX_LENGTH = 20;
export function cleanStayingRoom(v: unknown): { room: string | null } | { error: string } {
  if (v === null || v === undefined || v === "") return { room: null };
  if (typeof v !== "string") return { error: "Please check the room number." };
  const room = v.trim().replace(/\s+/g, " ");
  if (!room) return { error: "Please enter your room number at Beach Street." };
  if (room.length > ROOM_MAX_LENGTH) return { error: `The room number can be at most ${ROOM_MAX_LENGTH} characters.` };
  return { room };
}

/** Children under KIDS_AGE_LIMIT take the kids lesson (cheaper); from that
 *  age on, a participant automatically pays the adult price. Both values
 *  live in the database (course.kids_price / course.kids_age_limit) and are
 *  editable in Admin → Settings; these are only the fallbacks. */
export const DEFAULT_KIDS_PRICE = 2000;
export const DEFAULT_KIDS_AGE_LIMIT = 12;

/** Group discount: 10% off the adult-priced participants when 3 or more of
 *  them (age 12+) book together. Kids lessons don't count and aren't discounted. */
export const GROUP_DISCOUNT_RATE = 0.1;
export const GROUP_DISCOUNT_MIN_ADULTS = 3;

export interface PricingConfig {
  price: number;          // adult price per person
  kids_price: number;     // kids lesson price per child
  kids_age_limit: number; // under this age → kids price
}

export interface PriceBreakdown {
  people: number;
  adults: number;
  kids: number;
  adultSubtotal: number;
  kidsSubtotal: number;
  subtotal: number;
  discount: number;
  total: number;
}

export function isKid(age: number | null | undefined, cfg: Pick<PricingConfig, "kids_age_limit">): boolean {
  return typeof age === "number" && age < cfg.kids_age_limit;
}

/** `ages`: one entry per participant; an unknown age (null) is priced as an adult. */
export function calcPrice(ages: (number | null)[], cfg: PricingConfig): PriceBreakdown {
  const kids = ages.filter((a) => isKid(a, cfg)).length;
  const adults = ages.length - kids;
  const adultSubtotal = adults * Math.max(0, cfg.price);
  const kidsSubtotal = kids * Math.max(0, cfg.kids_price);
  const discount = adults >= GROUP_DISCOUNT_MIN_ADULTS ? Math.round(adultSubtotal * GROUP_DISCOUNT_RATE) : 0;
  const subtotal = adultSubtotal + kidsSubtotal;
  return { people: ages.length, adults, kids, adultSubtotal, kidsSubtotal, subtotal, discount, total: subtotal - discount };
}
