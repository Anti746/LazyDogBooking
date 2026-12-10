import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { TIME_SLOTS, calcPrice, cleanStayingRoom, validateParticipants } from "@/lib/booking";
import { BookingError, bookedOnDay, deleteReservation, getCourse, getReservation, getSettings, setReservationStatus, updateBooking } from "@/lib/db";
import { sendBookingConfirmedEmail, sendBookingUpdatedEmail, sendSpotAvailableEmail } from "@/lib/email";
import { isUuid } from "@/lib/validate";
import type { Participant, ReservationStatus, UpdateBookingRequest } from "@/lib/types";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STATUSES: ReservationStatus[] = ["pending", "confirmed", "cancelled", "waitlist"];
/** Statuses that hold a guaranteed spot. */
const HOLDS_SPOT = (s: ReservationStatus) => s === "pending" || s === "confirmed";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isUuid(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  const status = body.status as ReservationStatus;
  if (!STATUSES.includes(status)) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  const before = await getReservation(id);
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

  await setReservationStatus(id, status);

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

/** Admin: edit a booking — contact details, date/time, room, notes and the
 *  participants (e.g. a child dropped out). The price is recalculated. */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isUuid(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = (await request.json().catch(() => null)) as UpdateBookingRequest | null;
  const name = typeof body?.customer?.name === "string" ? body.customer.name.trim() : "";
  const phone = typeof body?.customer?.phone === "string" ? body.customer.phone.trim() : "";
  const email = typeof body?.customer?.email === "string" ? body.customer.email.trim() : "";
  if (!body || !name || !phone) return NextResponse.json({ error: "Name and phone are required." }, { status: 400 });
  if (name.length > 120 || phone.length < 3 || phone.length > 30) return NextResponse.json({ error: "Please check the name and phone number." }, { status: 400 });
  if (email && (email.length > 100 || !EMAIL.test(email))) return NextResponse.json({ error: "Please check the email address." }, { status: 400 });
  if (typeof body.course_date !== "string" || !DATE.test(body.course_date)) return NextResponse.json({ error: "Invalid date." }, { status: 400 });
  if (!(TIME_SLOTS as readonly string[]).includes(body.course_time)) return NextResponse.json({ error: `Lesson time must be ${TIME_SLOTS.join(" or ")}.` }, { status: 400 });
  const participantError = validateParticipants(body.participants);
  if (participantError) return NextResponse.json({ error: participantError }, { status: 400 });
  const stay = cleanStayingRoom(body.staying_room);
  if ("error" in stay) return NextResponse.json({ error: stay.error }, { status: 400 });

  const before = await getReservation(id);
  if (!before) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const participants: Participant[] = body.participants.map((p) => ({ gender: p.gender, age: p.age, weight_kg: p.weight_kg, swimmer: p.swimmer }));
  // Adults keep the price they booked at; kids lessons and the age limit come from the current settings.
  const course = await getCourse();
  const price = calcPrice(participants.map((p) => p.age), { price: before.price_per_person, kids_price: course.kids_price, kids_age_limit: course.kids_age_limit });
  const special_requests = typeof body.special_requests === "string" ? body.special_requests.trim().slice(0, 500) || null : null;

  try {
    await updateBooking(id, {
      customer_name: name,
      customer_phone: phone,
      customer_email: email || null,
      course_date: body.course_date,
      course_time: body.course_time,
      participants,
      special_requests,
      staying_room: stay.room,
      subtotal: price.subtotal,
      discount: price.discount,
      total_price: price.total,
    });
  } catch (err) {
    if (err instanceof BookingError && err.code === "CAPACITY") {
      return NextResponse.json({ error: `Not enough free spots on that day: only ${err.free} of ${err.cap} are free. Nothing was changed.` }, { status: 409 });
    }
    if (err instanceof BookingError && err.code === "NOT_FOUND") return NextResponse.json({ error: "Not found" }, { status: 404 });
    console.error("BOOKING UPDATE ERROR:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Could not save the changes. If this keeps happening, check that supabase/migrations/0006_room_and_edit_booking.sql has been run." }, { status: 500 });
  }

  let emailSent: boolean | null = null;
  if (body.notify_customer && email && before.status !== "cancelled") {
    emailSent = (
      await sendBookingUpdatedEmail(
        {
          order_ref: before.order_ref, customer_name: name, customer_email: email, customer_phone: phone,
          course_name: before.course_name, course_date: body.course_date, course_time: body.course_time, participants,
          price_per_person: before.price_per_person, subtotal: price.subtotal, discount: price.discount, total_price: price.total,
          staying_room: stay.room,
        },
        before.status,
        before.total_price,
      ).catch(() => ({ ok: false }))
    ).ok;
  }
  return NextResponse.json({ ok: true, total_price: price.total, previous_total: before.total_price, emailSent });
}

/** GDPR right to erasure (Art. 17): permanently deletes the booking and its participants. */
export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isAuthed(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isUuid(id)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const ok = await deleteReservation(id);
  return ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: "Not found" }, { status: 404 });
}
