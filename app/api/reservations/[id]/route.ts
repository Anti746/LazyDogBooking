import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { bookedOnDay, deleteReservation, getReservation, getSettings, setReservationStatus } from "@/lib/db";
import { sendBookingConfirmedEmail, sendSpotAvailableEmail } from "@/lib/email";
import { isUuid } from "@/lib/validate";
import type { ReservationStatus } from "@/lib/types";

const STATUSES: ReservationStatus[] = ["pending", "confirmed", "cancelled", "waitlist"];
/** Statuses that hold a guaranteed spot. */
const HOLDS_SPOT = (s: ReservationStatus) => s === "pending" || s === "confirmed";

export async function PATCH(request: Request, { params }: { params: { id: string } }) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isUuid(params.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  const status = body.status as ReservationStatus;
  if (!STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const before = await getReservation(params.id);
  if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // Moving someone into a guaranteed spot (e.g. off the waitlist) must still fit the day.
  if (HOLDS_SPOT(status) && !HOLDS_SPOT(before.status)) {
    const [{ max_students_per_day: cap }, booked] = await Promise.all([getSettings(), bookedOnDay(before.course_date, before.id)]);
    const free = Math.max(0, cap - booked);
    if (before.number_of_people > free) {
      return NextResponse.json(
        { error: `Not enough free spots: this booking is ${before.number_of_people} ${before.number_of_people === 1 ? "person" : "people"}, but only ${free} of ${cap} spots are free on this day.` },
        { status: 409 },
      );
    }
  }

  await setReservationStatus(params.id, status);

  // Email the customer when they get a spot off the waitlist (payment details)
  // or when the booking actually becomes confirmed.
  let emailSent: boolean | null = null;
  let email: "spot" | "confirmed" | null = null;
  if (status === "pending" && before.status === "waitlist") {
    email = "spot";
    emailSent = (await sendSpotAvailableEmail(before).catch(() => ({ ok: false }))).ok;
  } else if (status === "confirmed" && before.status !== "confirmed") {
    email = "confirmed";
    emailSent = (await sendBookingConfirmedEmail(before).catch(() => ({ ok: false }))).ok;
  }
  return NextResponse.json({ ok: true, email, emailSent });
}

/** GDPR right to erasure (Art. 17): permanently deletes the booking and its participants. */
export async function DELETE(request: Request, { params }: { params: { id: string } }) {
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isUuid(params.id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ok = await deleteReservation(params.id);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
