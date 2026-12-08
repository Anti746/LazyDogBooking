"use client";

import { useEffect, useState } from "react";
import { AGE_MAX, AGE_MIN, DEFAULT_KIDS_AGE_LIMIT, DEFAULT_KIDS_PRICE, MAX_PEOPLE_PER_BOOKING, TIME_SLOTS, WEIGHT_MAX, WEIGHT_MIN, calcPrice, isKid } from "@/lib/booking";
import type { Participant, Reservation } from "@/lib/types";

// ─────────────────────────────────────────────────────────────────────────────
// Admin: edit a booking in place — contact details, date/time, Beach Street
// room, notes and the participants (e.g. remove a child who dropped out).
// The server recalculates the price; the preview here uses the same rules.
// ─────────────────────────────────────────────────────────────────────────────

const AGES = Array.from({ length: AGE_MAX - AGE_MIN + 1 }, (_, i) => AGE_MIN + i);

export function EditBookingForm({ reservation: r, onCancel, onSaved }: {
  reservation: Reservation;
  onCancel: () => void;
  onSaved: (message: string) => void;
}) {
  const [name, setName] = useState(r.customer_name);
  const [phone, setPhone] = useState(r.customer_phone);
  const [email, setEmail] = useState(r.customer_email ?? "");
  const [date, setDate] = useState(r.course_date);
  const [time, setTime] = useState(r.course_time);
  const [staying, setStaying] = useState(!!r.staying_room);
  const [room, setRoom] = useState(r.staying_room ?? "");
  const [notes, setNotes] = useState(r.special_requests ?? "");
  const [people, setPeople] = useState<Participant[]>(r.participants.map((p) => ({ ...p })));
  const [notify, setNotify] = useState(!!r.customer_email && r.status !== "cancelled");
  const [kids, setKids] = useState({ kids_price: DEFAULT_KIDS_PRICE, kids_age_limit: DEFAULT_KIDS_AGE_LIMIT });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/courses")
      .then((res) => res.json())
      .then((c) => {
        if (typeof c?.kids_price === "number" && typeof c?.kids_age_limit === "number") setKids({ kids_price: c.kids_price, kids_age_limit: c.kids_age_limit });
      })
      .catch(() => {});
  }, []);

  const cfg = { price: r.price_per_person, ...kids };
  const price = calcPrice(people.map((p) => p.age), cfg);
  const update = (i: number, patch: Partial<Participant>) => setPeople((list) => list.map((p, k) => (k === i ? { ...p, ...patch } : p)));

  async function save() {
    setError(null);
    if (!name.trim() || !phone.trim()) return setError("Name and phone are required.");
    if (staying && !room.trim()) return setError("Enter the room number, or set 'Staying at Beach Street' to No.");
    if (people.length === 0) return setError("A booking needs at least one person.");
    setSaving(true);
    try {
      const res = await fetch(`/api/reservations/${r.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: { name, phone, email },
          course_date: date,
          course_time: time,
          participants: people,
          special_requests: notes,
          staying_room: staying ? room.trim() : null,
          notify_customer: notify,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error ?? "Could not save the changes.");
      const totalNote = data.total_price !== data.previous_total
        ? ` New total ${Number(data.total_price).toLocaleString()} Rs (was ${Number(data.previous_total).toLocaleString()} Rs).`
        : "";
      const emailNote = data.emailSent === true ? " The customer was emailed the updated booking ✓"
        : data.emailSent === false ? " But the email to the customer could NOT be sent — please tell them directly." : "";
      onSaved(`Booking #${r.order_ref} saved.${totalNote}${emailNote}`);
    } catch {
      setError("No connection — please try again.");
    } finally {
      setSaving(false);
    }
  }

  const field = "w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none focus:border-brown";
  const label = "mb-1 block text-xs font-semibold uppercase tracking-wide text-ink-soft";

  return (
    <div className="mt-3 space-y-4 rounded-xl border border-brown/40 bg-sand p-4">
      <p className="font-semibold">Edit booking #{r.order_ref}</p>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block"><span className={label}>Name</span><input className={field} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
        <label className="block"><span className={label}>Phone / WhatsApp</span><input className={field} value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={30} /></label>
        <label className="block"><span className={label}>Email</span><input className={field} value={email} onChange={(e) => setEmail(e.target.value)} maxLength={100} type="email" /></label>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="block"><span className={label}>Date</span><input className={field} type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        <label className="block">
          <span className={label}>Time</span>
          <select className={field} value={time} onChange={(e) => setTime(e.target.value)}>
            {TIME_SLOTS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="block">
          <span className={label}>At Beach Street?</span>
          <select className={field} value={staying ? "yes" : "no"} onChange={(e) => setStaying(e.target.value === "yes")}>
            <option value="no">No</option>
            <option value="yes">Yes</option>
          </select>
        </label>
        {staying && <label className="block"><span className={label}>Room</span><input className={field} value={room} onChange={(e) => setRoom(e.target.value)} maxLength={20} /></label>}
      </div>

      <div>
        <span className={label}>People</span>
        <div className="space-y-2">
          {people.map((p, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-white p-2 text-sm">
              <span className="w-6 font-semibold">#{i + 1}</span>
              <select className="rounded-md border border-line px-2 py-1.5" value={p.gender} onChange={(e) => update(i, { gender: e.target.value as Participant["gender"] })}>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
              <select className="rounded-md border border-line px-2 py-1.5" value={p.age} onChange={(e) => update(i, { age: Number(e.target.value) })} aria-label="Age">
                {AGES.map((a) => <option key={a} value={a}>{a} y</option>)}
              </select>
              <input
                className="w-20 rounded-md border border-line px-2 py-1.5"
                type="number"
                min={WEIGHT_MIN}
                max={WEIGHT_MAX}
                value={p.weight_kg}
                onChange={(e) => update(i, { weight_kg: Math.round(Number(e.target.value)) })}
                aria-label="Weight in kg"
              />
              <span className="text-ink-soft">kg</span>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={p.swimmer} onChange={(e) => update(i, { swimmer: e.target.checked })} /> swimmer
              </label>
              {isKid(p.age, cfg) && <span className="text-xs text-ink-soft">(kids lesson)</span>}
              <button
                type="button"
                onClick={() => setPeople((list) => list.filter((_, k) => k !== i))}
                disabled={people.length === 1}
                title={people.length === 1 ? "A booking needs at least one person — cancel the booking instead" : "Remove this person"}
                className="ml-auto rounded-md border border-rust/40 px-2 py-1 text-xs font-semibold text-rust hover:bg-rust-soft disabled:opacity-40"
              >
                Remove
              </button>
            </div>
          ))}
        </div>
        {people.length < MAX_PEOPLE_PER_BOOKING && (
          <button
            type="button"
            onClick={() => setPeople((list) => [...list, { gender: "female", age: 30, weight_kg: 65, swimmer: true }])}
            className="mt-2 rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold hover:bg-sand"
          >
            + Add person
          </button>
        )}
      </div>

      <label className="block"><span className={label}>Notes</span><textarea className={`${field} min-h-[60px]`} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} /></label>

      <div className="rounded-lg border border-line bg-white p-3 text-sm">
        <p>
          New total: <strong>{price.total.toLocaleString()} Rs</strong>
          {price.discount > 0 && <span className="text-sage-dark"> (group discount −{price.discount.toLocaleString()} Rs)</span>}
          {price.total !== r.total_price && <span className="text-ink-soft"> · was {r.total_price.toLocaleString()} Rs</span>}
        </p>
        {r.status === "confirmed" && price.total !== r.total_price && (
          <p className="mt-1 text-xs text-rust">This booking is already paid — settle the difference with the customer.</p>
        )}
      </div>

      {r.customer_email !== null || email ? (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} disabled={!email.trim() || r.status === "cancelled"} />
          Email the customer the updated booking
        </label>
      ) : null}

      {error && <p className="rounded-lg border border-rust/40 bg-rust-soft px-3 py-2 text-sm text-rust">{error}</p>}

      <div className="flex gap-2">
        <button onClick={save} disabled={saving} className="rounded-lg bg-brown px-4 py-2 text-sm font-semibold text-white hover:bg-brown-dark disabled:opacity-60">
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button onClick={onCancel} disabled={saving} className="rounded-lg border border-line bg-white px-4 py-2 text-sm font-semibold hover:bg-sand">Cancel</button>
      </div>
    </div>
  );
}
