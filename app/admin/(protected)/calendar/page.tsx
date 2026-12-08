"use client";

import { useEffect, useMemo, useState } from "react";
import { EditBookingForm } from "@/components/EditBookingForm";
import type { Reservation, ReservationStatus, Settings } from "@/lib/types";

function ymd(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

const STATUS_LABEL: Record<ReservationStatus, string> = { pending: "Pending", confirmed: "Confirmed", cancelled: "Cancelled", waitlist: "Waitlist" };
const STATUS_CLASS: Record<ReservationStatus, string> = {
  waitlist: "bg-sand text-ink border-brown/50",
  pending: "bg-yellow-soft text-ink border-yellow",
  confirmed: "bg-sage-soft text-ink border-sage",
  cancelled: "bg-rust-soft text-rust border-rust/40",
};

export default function CalendarPage() {
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  });
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);

  // ?date=YYYY-MM-DD (from the new-booking email) opens that month and day.
  useEffect(() => {
    const d = new URLSearchParams(window.location.search).get("date");
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    const [y, m] = d.split("-").map(Number);
    setMonth(new Date(Date.UTC(y, m - 1, 1)));
    setSelected(d);
  }, []);

  async function load() {
    setLoading(true);
    // Only fetch the 6 weeks on screen — never the whole customer list.
    const first = new Date(month);
    const gridStart = new Date(first);
    gridStart.setUTCDate(gridStart.getUTCDate() - ((first.getUTCDay() + 6) % 7));
    const gridEnd = new Date(gridStart);
    gridEnd.setUTCDate(gridEnd.getUTCDate() + 41);
    const [res, sett] = await Promise.all([
      fetch(`/api/reservations?from=${ymd(gridStart)}&to=${ymd(gridEnd)}`).then((r) => r.json()),
      fetch("/api/settings").then((r) => r.json()),
    ]);
    setReservations(Array.isArray(res) ? res : []);
    setSettings(sett);
    setLoading(false);
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [month]);

  const cap = settings?.max_students_per_day ?? 8;

  // Guaranteed spots (pending + confirmed) and, separately, the waitlist.
  const byDate = useMemo(() => {
    const map = new Map<string, number>();
    reservations.forEach((r) => {
      if (r.status !== "pending" && r.status !== "confirmed") return;
      map.set(r.course_date, (map.get(r.course_date) ?? 0) + r.number_of_people);
    });
    return map;
  }, [reservations]);
  const waitByDate = useMemo(() => {
    const map = new Map<string, number>();
    reservations.forEach((r) => {
      if (r.status !== "waitlist") return;
      map.set(r.course_date, (map.get(r.course_date) ?? 0) + r.number_of_people);
    });
    return map;
  }, [reservations]);

  const weeks = useMemo(() => {
    const first = new Date(month);
    const startDay = (first.getUTCDay() + 6) % 7; // Monday = 0
    const gridStart = new Date(first);
    gridStart.setUTCDate(gridStart.getUTCDate() - startDay);
    const days: Date[] = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(gridStart);
      d.setUTCDate(d.getUTCDate() + i);
      days.push(d);
    }
    const rows: Date[][] = [];
    for (let i = 0; i < 6; i++) rows.push(days.slice(i * 7, i * 7 + 7));
    return rows;
  }, [month]);

  const now = new Date();
  const today = ymd(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())));

  // Bookings with a spot first (by time), then the waitlist in the order people joined it.
  const dayReservations = reservations.filter((r) => r.course_date === selected);
  const selectedReservations = [
    ...dayReservations.filter((r) => r.status !== "waitlist").sort((a, b) => a.course_time.localeCompare(b.course_time)),
    ...dayReservations.filter((r) => r.status === "waitlist").sort((a, b) => a.created_at.localeCompare(b.created_at)),
  ];
  const waitlistPosition = (id: string) => dayReservations.filter((r) => r.status === "waitlist").sort((a, b) => a.created_at.localeCompare(b.created_at)).findIndex((r) => r.id === id) + 1;

  async function setStatus(r: Reservation, status: ReservationStatus) {
    const res = await fetch(`/api/reservations/${r.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setNotice(`NOT changed — ${data.error ?? "something went wrong"}`);
    else if (data.email === "spot") setNotice(data.emailSent ? `Spot offered — ${r.customer_name} got the payment email ✓` : `Spot offered — but the email could NOT be sent. Please contact ${r.customer_name} directly.`);
    else if (data.email === "confirmed") setNotice(data.emailSent ? "Confirmed — confirmation email sent to the customer ✓" : "Confirmed — but the confirmation email could NOT be sent. Please contact the customer directly.");
    else if (status === "cancelled" && r.status !== "waitlist" && r.status !== "cancelled") {
      const waiting = reservations.filter((x) => x.course_date === r.course_date && x.status === "waitlist").length;
      if (waiting > 0) setNotice(`A spot opened up — ${waiting} waitlist booking${waiting === 1 ? " is" : "s are"} waiting for this day. Click "Offer spot" to give them the place.`);
    }
    load();
  }
  async function erase(id: string, who: string) {
    if (!window.confirm(`Permanently delete ${who}'s booking and all participant data? This cannot be undone.`)) return;
    await fetch(`/api/reservations/${id}`, { method: "DELETE" });
    load();
  }

  return (
    <div>
      {notice && (
        <div className={`mb-4 flex items-start justify-between gap-3 rounded-xl px-4 py-3 text-sm font-semibold ${notice.includes("NOT") ? "bg-rust-soft text-rust" : "bg-sage-soft text-sage-dark"}`}>
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="shrink-0 underline">Dismiss</button>
        </div>
      )}
      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-2xl font-bold">
          {month.toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
        </h2>
        <div className="flex gap-2">
          <button onClick={() => setMonth((m) => { const d = new Date(m); d.setUTCMonth(d.getUTCMonth() - 1); return d; })} className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper">←</button>
          <button onClick={() => { const now = new Date(); setMonth(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))); }} className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper">Today</button>
          <button onClick={() => setMonth((m) => { const d = new Date(m); d.setUTCMonth(d.getUTCMonth() + 1); return d; })} className="rounded-lg border border-line px-3 py-1.5 hover:bg-paper">→</button>
        </div>
      </div>

      {loading ? (
        <p className="text-ink-soft">Loading…</p>
      ) : (
        <div className="overflow-hidden rounded-card border border-line bg-paper">
          <div className="grid grid-cols-7 border-b border-line bg-sand text-center text-xs font-semibold text-ink-soft">
            {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <div key={d} className="py-2">{d}</div>)}
          </div>
          {weeks.map((week, wi) => (
            <div key={wi} className="grid grid-cols-7">
              {week.map((day) => {
                const dateStr = ymd(day);
                const inMonth = day.getUTCMonth() === month.getUTCMonth();
                const booked = byDate.get(dateStr) ?? 0;
                const waiting = waitByDate.get(dateStr) ?? 0;
                const isToday = dateStr === today;
                const full = booked >= cap;
                return (
                  <button
                    key={dateStr}
                    onClick={() => setSelected(dateStr)}
                    className={`min-h-20 border-b border-r border-line p-2 text-left align-top transition hover:bg-sand ${inMonth ? "" : "opacity-40"} ${selected === dateStr ? "ring-2 ring-inset ring-brown" : ""}`}
                  >
                    <div className={`text-sm font-semibold ${isToday ? "text-brown" : ""}`}>{day.getUTCDate()}</div>
                    {booked > 0 && (
                      <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-[11px] font-bold ${full ? "border-rust/40 bg-rust-soft text-rust" : "border-sage bg-sage-soft text-sage-dark"}`}>
                        {booked}/{cap}
                      </span>
                    )}
                    {waiting > 0 && (
                      <span className="mt-1 block w-fit rounded-full border border-brown/50 bg-sand px-2 py-0.5 text-[11px] font-bold text-ink">+{waiting} waiting</span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      )}

      {selected && (
        <section className="mt-6 rounded-card border border-line bg-paper p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-bold">
              {new Date(`${selected}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}
              {" · "}{byDate.get(selected) ?? 0}/{cap} spots
              {(waitByDate.get(selected) ?? 0) > 0 && <span className="text-ink-soft"> · {waitByDate.get(selected)} on waitlist</span>}
            </h3>
            <button onClick={() => setSelected(null)} className="text-sm text-ink-soft hover:underline">Close</button>
          </div>

          {selectedReservations.length === 0 ? (
            <p className="text-ink-soft">No bookings for this day yet.</p>
          ) : (
            <div className="space-y-3">
              {selectedReservations.map((r) => (
                <div key={r.id} className="rounded-xl border border-line p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{r.course_time} · {r.customer_name} · {r.number_of_people} {r.number_of_people === 1 ? "person" : "people"}</p>
                      <ul className="mt-1 space-y-0.5 text-sm text-ink-soft">
                        {r.participants.map((p, i) => (
                          <li key={i}>
                            #{i + 1} · {p.gender === "male" ? "M" : "F"} · {p.age} y{p.age < 12 ? " (kids lesson)" : ""} · {p.weight_kg} kg ·{" "}
                            <span className={p.swimmer ? "" : "font-bold text-rust"}>{p.swimmer ? "swimmer" : "NON-SWIMMER"}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="text-sm text-ink-soft">{r.customer_phone}{r.customer_email ? ` · ${r.customer_email}` : ""}</p>
                      <p className="text-sm text-ink-soft">{r.staying_room ? <>Beach Street · room <strong className="text-ink">{r.staying_room}</strong></> : "Not staying at Beach Street"}</p>
                      {r.special_requests && <p className="text-sm italic text-ink-soft">„{r.special_requests}"</p>}
                    </div>
                    <div className="text-right">
                      <p className="font-bold">{r.total_price.toLocaleString()} Rs</p>
                      {r.discount > 0 && <p className="text-xs text-sage-dark">group discount −{r.discount.toLocaleString()} Rs</p>}
                      <p className="text-xs text-ink-soft">Waiver ✓ {new Date(r.waiver_accepted_at).toLocaleDateString("en-GB")} (v{r.waiver_version})</p>
                      <span className={`mt-1 inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}{r.status === "waitlist" ? ` #${waitlistPosition(r.id)}` : ""}</span>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {r.status === "waitlist" ? (
                      <button onClick={() => setStatus(r, "pending")} title="Gives them a spot and emails the payment details" className="rounded-lg bg-brown px-3 py-1.5 text-sm font-semibold text-white hover:bg-brown-dark">Offer spot</button>
                    ) : (
                      <>
                        {r.status !== "confirmed" && <button onClick={() => setStatus(r, "confirmed")} className="rounded-lg bg-brown px-3 py-1.5 text-sm font-semibold text-white hover:bg-brown-dark">Confirm</button>}
                        {r.status !== "pending" && <button onClick={() => setStatus(r, "pending")} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:bg-sand">Back to pending</button>}
                      </>
                    )}
                    {r.status !== "cancelled" && <button onClick={() => setStatus(r, "cancelled")} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:bg-sand">{r.status === "waitlist" ? "Remove from waitlist" : "Cancel"}</button>}
                    <button onClick={() => setEditingId(editingId === r.id ? null : r.id)} className="rounded-lg border border-line px-3 py-1.5 text-sm font-semibold hover:bg-sand">{editingId === r.id ? "Close edit" : "Edit"}</button>
                    <button onClick={() => erase(r.id, r.customer_name)} className="ml-auto rounded-lg border border-rust/40 px-3 py-1.5 text-sm font-semibold text-rust hover:bg-rust-soft">Delete data</button>
                  </div>
                  {editingId === r.id && (
                    <EditBookingForm
                      reservation={r}
                      onCancel={() => setEditingId(null)}
                      onSaved={(message) => { setEditingId(null); setNotice(message); load(); }}
                    />
                  )}
                </div>
              ))}

            </div>
          )}
        </section>
      )}
    </div>
  );
}
