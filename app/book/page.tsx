"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AGE_MAX, AGE_MIN, DEFAULT_KIDS_AGE_LIMIT, DEFAULT_KIDS_PRICE, GROUP_DISCOUNT_MIN_ADULTS, MAX_PEOPLE_PER_BOOKING, TIME_SLOTS, WEIGHT_MAX, WEIGHT_MIN, addDays, calcPrice, goaNow, isKid, slotStillOpen } from "@/lib/booking";
import { SWIMMING_ABILITIES, type SwimmingAbility } from "@/lib/kids-club";
import { WAIVER_CHECKBOX_LABEL, WAIVER_CLAUSES, WAIVER_TITLE, WAIVER_VERSION } from "@/lib/waiver";
import { BrandName } from "@/components/BrandName";
import type { PriceBreakdown } from "@/lib/booking";
import type { Course, Gender } from "@/lib/types";

// ─────────────────────────────────────────────────────────────────────────────
// Two screens, one card:
//   1) details — who's coming (one card per person: gender, age, weight,
//                swimmer / non-swimmer), date and time
//   2) contact — name / phone / email / notes, summary, liability waiver
// Two lessons: Adult Lesson (age 12+) and Kids Lesson (under 12). The price
// follows from each participant's age (lib/booking.ts).
// ─────────────────────────────────────────────────────────────────────────────

type Stage = "details" | "contact" | "completed";

interface DayInfo { booked: number; cap: number; free: number }

/** A participant while the form is being filled in — every field starts empty. */
interface Draft {
  gender: Gender | null;
  age: number | null;
  weight_kg: number | null;
  swimmer: boolean | null;
}

const COUNT_OPTIONS = Array.from({ length: MAX_PEOPLE_PER_BOOKING }, (_, i) => i + 1); // 1..8
const WEIGHT_OPTIONS = Array.from({ length: (WEIGHT_MAX - WEIGHT_MIN) / 5 + 1 }, (_, i) => WEIGHT_MIN + i * 5); // 15, 20 … 150
const WINDOW_DAYS = 28;


function prettyDate(s: string): string {
  return new Date(s + "T00:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
}

function emptyDraft(): Draft {
  return { gender: null, age: null, weight_kg: null, swimmer: null };
}

function missingField(p: Draft): string | null {
  if (!p.gender) return "gender";
  if (p.age === null) return "age";
  if (p.weight_kg === null) return "weight";
  if (p.swimmer === null) return "swimmer / non-swimmer";
  return null;
}

function Toggle<T extends string | boolean>({ value, options, onChange, bad }: { value: T | null; options: { v: T; label: string }[]; onChange: (v: T) => void; bad?: boolean }) {
  return (
    <div className={`flex rounded-md border p-0.5 ${bad ? "border-red-400" : "border-line2"}`}>
      {options.map((o) => (
        <button
          key={String(o.v)}
          type="button"
          onClick={() => onChange(o.v)}
          aria-pressed={value === o.v}
          className={`flex-1 rounded-[5px] px-3 py-2 text-sm font-semibold transition-all duration-150 ${
            value === o.v ? "bg-slate text-white" : "text-slate-soft hover:text-slate"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function PriceLines({ price, unit, kidsUnit, ageLimit }: { price: PriceBreakdown; unit: number; kidsUnit: number; ageLimit: number }) {
  return (
    <>
      {price.adults > 0 && <p>{price.adults} × Adult Lesson ({unit.toLocaleString()} Rs) = {price.adultSubtotal.toLocaleString()} Rs</p>}
      {price.kids > 0 && <p>{price.kids} × Kids Lesson ({kidsUnit.toLocaleString()} Rs) = {price.kidsSubtotal.toLocaleString()} Rs</p>}
      {price.discount > 0 && <p className="text-accent">Group discount (10% off age {ageLimit}+) −{price.discount.toLocaleString()} Rs</p>}
      <p className="pt-1 text-sm font-semibold text-slate">Total <span className="text-accent">{price.total.toLocaleString()} Rs</span></p>
    </>
  );
}

export default function BookingPage() {
  const [course, setCourse] = useState<Course | null>(null);
  useEffect(() => {
    fetch("/api/courses").then((r) => r.json()).then(setCourse).catch(() => setCourse(null));
  }, []);

  const [stage, setStage] = useState<Stage>("details");
  const topRef = useRef<HTMLDivElement>(null);
  useEffect(() => { topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }, [stage]);

  // ── People ──────────────────────────────────────────────────────────────
  const [headcount, setHeadcount] = useState(1);
  const [people, setPeople] = useState<Draft[]>([emptyDraft()]);

  // Keep one card per person in sync with the two counters, preserving what's
  // already filled in for people who stay.
  useEffect(() => {
    setPeople((prev) => {
      return Array.from({ length: headcount }, (_, i) => prev[i] ?? emptyDraft());
    });
  }, [headcount]);

  function updatePerson(i: number, patch: Partial<Draft>) {
    setPeople((prev) => prev.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  }


  // ── Date & time ─────────────────────────────────────────────────────────
  const [date, setDate] = useState("");
  const [time, setTime] = useState<string>("");
  const [page, setPage] = useState(0);
  const [loadingCalendar, setLoadingCalendar] = useState(true);
  const [dayInfo, setDayInfo] = useState<Record<string, DayInfo>>({});
  const [cap, setCap] = useState(8);

  // The clock, in Goa time, refreshed every 30 s so a lesson that has just
  // started can't be picked any more (and a new day starts at Goa midnight).
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);
  const goaToday = goaNow(now).date;
  const slotOpen = (d: string, t: string) => slotStillOpen(d, t, now);
  /** Today, once both lessons have started. */
  const dayClosed = (d: string) => TIME_SLOTS.every((t) => !slotOpen(d, t));

  // Rolling 4-week window starting today (Goa) — past days are never shown.
  const windowDates = useMemo(
    () => Array.from({ length: WINDOW_DAYS }, (_, i) => addDays(goaToday, page * WINDOW_DAYS + i)),
    [page, goaToday],
  );

  // Drop a choice that is no longer bookable (lesson started / day over).
  useEffect(() => {
    if (date && dayClosed(date)) { setDate(""); setTime(""); }
    else if (date && time && !slotOpen(date, time)) setTime("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, date, time]);

  useEffect(() => {
    let cancelled = false;
    setLoadingCalendar(true);
    const months = Array.from(new Set(windowDates.map((d) => d.slice(0, 7))));
    Promise.all(months.map((m) => fetch(`/api/availability?month=${m}`).then((r) => r.json())))
      .then((results) => {
        if (cancelled) return;
        setDayInfo(Object.assign({}, ...results.map((r) => r.days ?? {})));
        if (results[0]?.cap) setCap(results[0].cap);
      })
      .catch(() => { if (!cancelled) setDayInfo({}); })
      .finally(() => { if (!cancelled) setLoadingCalendar(false); });
    return () => { cancelled = true; };
  }, [windowDates]);

  const freeOn = (d: string) => dayInfo[d]?.free ?? cap;
  // A day that can't fit the whole group is still bookable — onto the waitlist.
  // (The server decides for sure; this only drives what the page shows.)
  const isWaitlistDay = (d: string) => freeOn(d) < Math.max(1, headcount);
  const waitlist = !!date && isWaitlistDay(date);

  function windowLabel(): string {
    const fmt = (s: string) => new Date(s + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });
    return `${fmt(windowDates[0])} – ${fmt(windowDates[windowDates.length - 1])}`;
  }

  // ── Contact & waiver ────────────────────────────────────────────────────
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [waiverAccepted, setWaiverAccepted] = useState(false);

  // ── Kids Club admission (only when the booking includes a child) ─────────
  const [kcParentFirst, setKcParentFirst] = useState("");
  const [kcParentLast, setKcParentLast] = useState("");
  /** Keyed by the child's participant index. */
  const [kcChildren, setKcChildren] = useState<Record<number, { name: string; swimming: SwimmingAbility | null }>>({});
  const setKcChild = (i: number, patch: Partial<{ name: string; swimming: SwimmingAbility | null }>) =>
    setKcChildren((prev) => ({ ...prev, [i]: { ...(prev[i] ?? { name: "", swimming: null }), ...patch } }));

  // ── Validation & submit ─────────────────────────────────────────────────
  const [showErrors, setShowErrors] = useState(false);
  const [detailsMsg, setDetailsMsg] = useState<string | null>(null);
  const [contactMsg, setContactMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<{ order_ref: string; total: number; emailSent: boolean; waitlist: boolean } | null>(null);

  useEffect(() => { setDetailsMsg(null); }, [people, date, time]);
  useEffect(() => { setContactMsg(null); }, [name, phone, email, waiverAccepted, kcParentFirst, kcParentLast, kcChildren]);

  // Pricing comes from the database (editable in Admin → Settings).
  const cfg = {
    price: course?.price ?? 0,
    kids_price: course?.kids_price ?? DEFAULT_KIDS_PRICE,
    kids_age_limit: course?.kids_age_limit ?? DEFAULT_KIDS_AGE_LIMIT,
  };
  // People whose age isn't picked yet are shown at the adult price.
  const price = calcPrice(people.map((p) => p.age), cfg);
  /** Participant indexes of the children (under the kids age limit). */
  const kidIndexes = people.map((p, i) => (p.age !== null && isKid(p.age, cfg) ? i : -1)).filter((i) => i >= 0);
  const hasKids = kidIndexes.length > 0;
  const kcChild = (i: number) => kcChildren[i] ?? { name: "", swimming: null };
  function kidsClubMissing(): string | null {
    if (!hasKids) return null;
    if (!kcParentFirst.trim() || !kcParentLast.trim()) return "Kids Club admission: please enter the parent's first and last name.";
    for (const i of kidIndexes) {
      if (!kcChild(i).name.trim()) return `Kids Club admission: please enter the name of ${personLabel(i)}.`;
      if (!kcChild(i).swimming) return `Kids Club admission: please choose the swimming ability of ${kcChild(i).name.trim()}.`;
    }
    return null;
  }

  function personLabel(i: number): string {
    return `Person ${i + 1}`;
  }

  function goToContact() {
    setShowErrors(true);
    const badIndex = people.findIndex((p) => missingField(p) !== null);
    if (badIndex >= 0) {
      document.getElementById(`person-${badIndex}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return setDetailsMsg(`${personLabel(badIndex)}: please choose ${missingField(people[badIndex])}.`);
    }
    if (!date) {
      document.getElementById("date-section")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return setDetailsMsg("Please pick a date.");
    }
    if (!time) return setDetailsMsg("Please pick a lesson time.");
    setShowErrors(false);
    setStage("contact");
  }

  async function submit() {
    if (!name.trim() || !phone.trim() || !email.trim()) return setContactMsg("Please fill in your name, phone number and email.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setContactMsg("Please check your email address.");
    const kcError = kidsClubMissing();
    if (kcError) {
      document.getElementById("kids-club")?.scrollIntoView({ behavior: "smooth", block: "start" });
      return setContactMsg(kcError);
    }
    if (!waiverAccepted) return setContactMsg("Please read and accept the liability waiver to continue.");
    setSubmitting(true);
    setContactMsg(null);
    try {
      const res = await fetch("/api/reservations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customer: { name, phone, email },
          course_date: date,
          course_time: time,
          participants: people,
          special_requests: notes,
          waiver_accepted: waiverAccepted,
          waiver_version: WAIVER_VERSION,
          ...(hasKids && {
            kids_club: {
              parent_first_name: kcParentFirst,
              parent_last_name: kcParentLast,
              children: kidIndexes.map((i) => kcChild(i)),
            },
          }),
        }),
      });
      const data = await res.json();
      if (!res.ok) return setContactMsg(data.error || "Something went wrong. Please try again.");
      setConfirmation({ order_ref: data.reservation.order_ref, total: data.reservation.total_price, emailSent: !!data.emailSent, waitlist: data.reservation.status === "waitlist" });
      setStage("completed");
    } catch {
      setContactMsg("Could not submit — please check your connection and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  function resetAll() {
    setHeadcount(1); setPeople([emptyDraft()]);
    setKcParentFirst(""); setKcParentLast(""); setKcChildren({});
    setDate(""); setTime(""); setPage(0);
    setName(""); setPhone(""); setEmail(""); setNotes(""); setWaiverAccepted(false);
    setShowErrors(false); setDetailsMsg(null); setContactMsg(null); setConfirmation(null);
    setStage("details");
  }

  // ── Styling helpers ─────────────────────────────────────────────────────
  const fieldCls = "w-full rounded-md border bg-white px-3 py-2.5 text-sm text-slate outline-none transition-colors focus:border-accent";
  const labelCls = "mb-1.5 block font-mono2 text-[10px] font-semibold uppercase tracking-widest text-slate-soft";
  const errBorder = (bad: boolean) => (bad ? "border-red-400" : "border-line2");

  const stageLabel = stage === "details" ? "1 / 2 · Booking" : stage === "contact" ? "2 / 2 · Your details" : "Done";

  return (
    <div className="min-h-screen bg-surface font-sans2 text-slate">
      <div ref={topRef} className="mx-auto max-w-2xl px-4 py-8 sm:px-5 sm:py-10">
        <div className="overflow-hidden rounded-tl-[32px] rounded-br-[32px] border border-line2 bg-white">
          {/* ── Header ─────────────────────────────────────────────────── */}
          <div className="flex items-center justify-between gap-4 border-b border-line2 px-6 py-5">
            <div>
              <a href="/" className="block transition-colors hover:text-accent"><h1 className="text-[1.65rem] leading-[0.95] text-slate"><BrandName twoLines /></h1></a>
              <p className="mt-1 font-mono2 text-[10px] uppercase tracking-[0.2em] text-slate-soft">Goa · India</p>
            </div>
            <span className="shrink-0 text-right font-mono2 text-[11px] uppercase tracking-widest text-slate-soft">{stageLabel}</span>
          </div>

          {/* ── 1) DETAILS ─────────────────────────────────────────────── */}
          {stage === "details" && (
            <div className="space-y-7 p-6">
              <div className="divide-y divide-line2 rounded-xl border border-line2 bg-surface">
                <div className="flex items-baseline justify-between px-4 py-3">
                  <span>
                    <span className="font-heading text-lg font-bold">Adult Lesson</span>
                    <span className="block font-mono2 text-[11px] text-slate-soft">age {cfg.kids_age_limit}+</span>
                  </span>
                  <span className="font-mono2 text-sm font-semibold text-accent">{course ? `${cfg.price.toLocaleString()} Rs` : "…"}</span>
                </div>
                <div className="flex items-baseline justify-between px-4 py-3">
                  <span>
                    <span className="font-heading text-lg font-bold">Kids Lesson</span>
                    <span className="block font-mono2 text-[11px] text-slate-soft">under {cfg.kids_age_limit}</span>
                  </span>
                  <span className="font-mono2 text-sm font-semibold text-accent">{course ? `${cfg.kids_price.toLocaleString()} Rs` : "…"}</span>
                </div>
              </div>
              <p className="-mt-4 text-xs text-slate-soft">The lesson is chosen automatically from each person&apos;s age.</p>

              <div>
                <span className={labelCls}>Number of people</span>
                <select className={`${fieldCls} border-line2`} value={headcount} onChange={(e) => setHeadcount(Number(e.target.value))}>
                  {COUNT_OPTIONS.map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>

              {people.length > 0 && (
                <div className="space-y-3">
                  {people.map((p, i) => {
                    return (
                      <div key={i} id={`person-${i}`} className="space-y-3 rounded-xl border border-line2 p-4">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-heading text-base font-bold">{personLabel(i)}</p>
                          {p.age !== null && (
                            <span className={`rounded-md px-2 py-0.5 font-mono2 text-[11px] font-semibold ${isKid(p.age, cfg) ? "bg-accent-ink text-accent" : "bg-surface2 text-slate-soft"}`}>
                              {isKid(p.age, cfg) ? `Kids Lesson · ${cfg.kids_price.toLocaleString()} Rs` : `Adult Lesson · ${cfg.price.toLocaleString()} Rs`}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <span className={labelCls}>Gender</span>
                            <Toggle
                              value={p.gender}
                              bad={showErrors && !p.gender}
                              onChange={(v) => updatePerson(i, { gender: v })}
                              options={[{ v: "male", label: "Male" }, { v: "female", label: "Female" }]}
                            />
                          </div>
                          <div>
                            <span className={labelCls}>Swimming</span>
                            <Toggle
                              value={p.swimmer}
                              bad={showErrors && p.swimmer === null}
                              onChange={(v) => updatePerson(i, { swimmer: v })}
                              options={[{ v: true, label: "Swimmer" }, { v: false, label: "Non-swimmer" }]}
                            />
                          </div>
                          <div>
                            <span className={labelCls}>Age</span>
                            <select
                              className={`${fieldCls} ${errBorder(showErrors && p.age === null)}`}
                              value={p.age ?? ""}
                              onChange={(e) => updatePerson(i, { age: e.target.value === "" ? null : Number(e.target.value) })}
                            >
                              <option value="">Select age</option>
                              {Array.from({ length: AGE_MAX - AGE_MIN + 1 }, (_, k) => AGE_MIN + k).map((n) => <option key={n} value={n}>{n}</option>)}
                            </select>
                          </div>
                          <div>
                            <span className={labelCls}>Weight</span>
                            <select
                              className={`${fieldCls} ${errBorder(showErrors && p.weight_kg === null)}`}
                              value={p.weight_kg ?? ""}
                              onChange={(e) => updatePerson(i, { weight_kg: e.target.value === "" ? null : Number(e.target.value) })}
                            >
                              <option value="">Select weight</option>
                              {WEIGHT_OPTIONS.map((n) => <option key={n} value={n}>{n} kg</option>)}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Date — rolling 4 weeks from tomorrow */}
              <div id="date-section">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className={labelCls}>Date</span>
                  {date && <span className="rounded-md bg-accent-ink px-2 py-0.5 font-mono2 text-[11px] font-semibold text-accent">{prettyDate(date)}</span>}
                </div>
                <div className={`space-y-3 rounded-xl border p-3 ${errBorder(showErrors && !date)}`}>
                  <div className="flex items-center justify-between">
                    <button type="button" onClick={() => setPage((m) => Math.max(0, m - 1))} disabled={page === 0} className="rounded-md border border-line2 px-2.5 py-1 font-mono2 text-slate transition-all hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-30">←</button>
                    <h3 className="font-mono2 text-xs font-semibold uppercase tracking-widest text-slate">{windowLabel()}</h3>
                    <button type="button" onClick={() => setPage((m) => Math.min(12, m + 1))} disabled={page >= 12} className="rounded-md border border-line2 px-2.5 py-1 font-mono2 text-slate transition-all hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-30">→</button>
                  </div>
                  <div className="grid grid-cols-7 gap-1.5 text-center font-mono2 text-[10px] uppercase tracking-wide text-slate-soft">
                    {["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"].map((d) => <div key={d}>{d}</div>)}
                  </div>
                  {loadingCalendar ? (
                    <div className="grid grid-cols-7 gap-1.5">
                      {Array.from({ length: WINDOW_DAYS }).map((_, i) => <div key={i} className="aspect-square animate-pulse rounded-md bg-surface2" />)}
                    </div>
                  ) : (
                    <div className="grid grid-cols-7 gap-1.5">
                      {Array.from({ length: (new Date(windowDates[0] + "T00:00:00").getDay() + 6) % 7 }).map((_, i) => <div key={`e${i}`} />)}
                      {windowDates.map((d) => {
                        const closed = dayClosed(d);
                        const onWaitlist = !closed && isWaitlistDay(d);
                        const isSelected = d === date;
                        const dayNum = Number(d.slice(-2));
                        const monthShort = dayNum === 1 ? new Date(d + "T00:00:00").toLocaleDateString("en-GB", { month: "short" }) : null;
                        let cls = "relative flex aspect-square flex-col items-center justify-center rounded-md border font-mono2 text-xs font-medium transition-all duration-150 ";
                        if (closed) cls += "cursor-not-allowed border-transparent bg-surface2 text-slate-soft/40";
                        else if (isSelected) cls += "border-accent bg-accent text-white ring-2 ring-accent ring-offset-2";
                        else if (onWaitlist) cls += "border-dashed border-line2 bg-surface2 text-slate-soft hover:border-accent hover:text-accent";
                        else cls += "border-line2 text-slate hover:-translate-y-0.5 hover:border-accent hover:text-accent";
                        return (
                          <button key={d} type="button" disabled={closed} onClick={() => setDate(d)} className={cls} title={closed ? "Today's lessons have already started" : onWaitlist ? "Fully booked — join the waitlist" : undefined}>
                            {isSelected && <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-slate text-[9px] font-bold text-white">✓</span>}
                            <span>{dayNum}</span>
                            <span className={`mt-0.5 text-[8px] leading-none ${isSelected ? "text-white/80" : "opacity-60"}`}>{monthShort ?? (d === goaToday ? "today" : onWaitlist ? "waitlist" : "\u00a0")}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
                {waitlist && (
                  <div className="mt-3 rounded-xl border border-accent bg-accent-ink px-4 py-3 text-sm text-slate">
                    <p className="font-semibold">{prettyDate(date)} is fully booked.</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-soft">
                      You can still book — you&apos;ll go on our <strong className="text-slate">waitlist</strong>. No payment now; if a spot opens up, we&apos;ll email you right away with the payment details. Or pick another day.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <span className={labelCls}>Lesson time</span>
                <div className="grid grid-cols-2 gap-2">
                  {TIME_SLOTS.map((t) => {
                    const started = !!date && !slotOpen(date, t);
                    return (
                      <button
                        key={t}
                        type="button"
                        disabled={started}
                        onClick={() => setTime(t)}
                        className={`rounded-md border px-4 py-3 font-mono2 text-sm font-semibold transition-all duration-150 ${
                          started
                            ? "cursor-not-allowed border-line2 bg-surface2 text-slate-soft/50"
                            : time === t ? "border-accent bg-accent text-white" : `${errBorder(showErrors && !time)} text-slate hover:border-accent hover:text-accent`
                        }`}
                      >
                        {t}
                        {started && <span className="block text-[10px] font-normal">already started</span>}
                      </button>
                    );
                  })}
                </div>
                {date === goaToday && <p className="mt-2 text-[11px] text-slate-soft">Same-day booking is possible until the lesson starts (Goa time).</p>}
              </div>

              {course && headcount > 0 && (
                <div className="space-y-1 rounded-xl border border-line2 bg-surface px-4 py-3 font-mono2 text-xs text-slate-soft">
                  <PriceLines price={price} unit={cfg.price} kidsUnit={cfg.kids_price} ageLimit={cfg.kids_age_limit} />
                  {price.discount === 0 && (
                    <p className="text-[11px]">Book {GROUP_DISCOUNT_MIN_ADULTS}+ people aged {cfg.kids_age_limit}+ together and get 10% off.</p>
                  )}
                </div>
              )}

              {detailsMsg && <p className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-center text-sm font-semibold text-red-600">{detailsMsg}</p>}

              <button onClick={goToContact} className="w-full rounded-md bg-accent px-5 py-4 text-base font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-slate">
                Continue →
              </button>
            </div>
          )}

          {/* ── 2) CONTACT + WAIVER ────────────────────────────────────── */}
          {stage === "contact" && (
            <div className="space-y-6 p-6">
              <div className="space-y-4">
                <div>
                  <span className={labelCls}>Full name</span>
                  <input className={`${fieldCls} ${errBorder(!!contactMsg && !name.trim())}`} value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" autoComplete="name" />
                </div>
                <div>
                  <span className={labelCls}>Phone / WhatsApp</span>
                  <input className={`${fieldCls} ${errBorder(!!contactMsg && !phone.trim())}`} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+91 …" type="tel" autoComplete="tel" />
                </div>
                <div>
                  <span className={labelCls}>Email</span>
                  <input className={`${fieldCls} ${errBorder(!!contactMsg && !email.trim())}`} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" type="email" autoComplete="email" />
                </div>
                <div>
                  <span className={labelCls}>Notes (optional)</span>
                  <textarea className={`${fieldCls} min-h-[72px] border-line2`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything we should know (please no medical details — tell the instructor in person)" />
                </div>
              </div>

              <div className="space-y-1.5 rounded-xl border border-line2 bg-surface p-4 font-mono2 text-xs text-slate-soft">
                <p className="text-sm font-semibold text-slate">Surf lesson · {prettyDate(date)} · {time}{waitlist && <span className="ml-2 rounded bg-accent px-1.5 py-0.5 text-[10px] uppercase tracking-wider text-white">Waitlist</span>}</p>
                {people.map((p, i) => (
                  <p key={i}>
                    {personLabel(i)} — {p.gender === "male" ? "Male" : "Female"}, {p.age} y, {p.weight_kg} kg, {p.swimmer ? "swimmer" : "non-swimmer"}
                  </p>
                ))}
                <div className="pt-1"><PriceLines price={price} unit={cfg.price} kidsUnit={cfg.kids_price} ageLimit={cfg.kids_age_limit} /></div>
                <p className="pt-1 text-[11px]">
                  {waitlist
                    ? "This day is full — you're joining the waitlist. Nothing to pay now; if a spot opens up, we'll email you the payment details (full price, 100%)."
                    : "Payment: the full price (100%) in advance — payment details are sent to your email."}
                </p>
              </div>

              {/* Kids Club admission — required, only when the booking includes a child */}
              {hasKids && (
                <div id="kids-club" className="scroll-mt-4 space-y-4 rounded-xl border border-accent bg-accent-ink p-4">
                  <div>
                    <p className="font-heading text-lg font-bold text-slate">Kids Club Admission</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-slate-soft">
                      Required because your booking includes {kidIndexes.length === 1 ? "a child" : "children"} under {cfg.kids_age_limit}.
                      {" "}We&apos;ll call you on WhatsApp at <strong className="text-slate">{phone.trim() || "the phone number above"}</strong>.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="block">
                      <span className={labelCls}>Parent&apos;s first name</span>
                      <input className={`${fieldCls} ${errBorder(!!contactMsg && !kcParentFirst.trim())}`} value={kcParentFirst} onChange={(e) => setKcParentFirst(e.target.value)} maxLength={60} autoComplete="given-name" />
                    </label>
                    <label className="block">
                      <span className={labelCls}>Parent&apos;s last name</span>
                      <input className={`${fieldCls} ${errBorder(!!contactMsg && !kcParentLast.trim())}`} value={kcParentLast} onChange={(e) => setKcParentLast(e.target.value)} maxLength={60} autoComplete="family-name" />
                    </label>
                  </div>
                  {kidIndexes.map((i) => (
                    <div key={i} className="space-y-3 rounded-lg border border-line2 bg-white p-3">
                      <p className="font-mono2 text-[11px] font-semibold uppercase tracking-widest text-slate-soft">{personLabel(i)} · {people[i].age} years</p>
                      <label className="block">
                        <span className={labelCls}>Child&apos;s name</span>
                        <input className={`${fieldCls} ${errBorder(!!contactMsg && !kcChild(i).name.trim())}`} value={kcChild(i).name} onChange={(e) => setKcChild(i, { name: e.target.value })} maxLength={80} />
                      </label>
                      <div>
                        <span className={labelCls}>Swimming ability</span>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {SWIMMING_ABILITIES.map((s) => (
                            <button
                              key={s.v}
                              type="button"
                              onClick={() => setKcChild(i, { swimming: s.v })}
                              aria-pressed={kcChild(i).swimming === s.v}
                              className={`rounded-md border px-3 py-2 text-sm font-semibold transition-colors ${
                                kcChild(i).swimming === s.v ? "border-accent bg-accent text-white" : `${errBorder(!!contactMsg && !kcChild(i).swimming)} bg-white text-slate hover:border-accent hover:text-accent`
                              }`}
                            >
                              {s.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* Liability waiver */}
              <div className="space-y-3">
                <span className={labelCls}>Liability waiver</span>
                <div className="max-h-64 overflow-y-auto rounded-xl border border-line2 bg-white p-4 text-xs leading-relaxed text-slate-soft">
                  <p className="mb-3 font-heading text-sm font-bold text-slate">{WAIVER_TITLE}</p>
                  <ol className="list-decimal space-y-2 pl-4">
                    {WAIVER_CLAUSES.map((c, i) => <li key={i}>{c}</li>)}
                  </ol>
                  <p className="mt-3 font-mono2 text-[10px] uppercase tracking-widest">Version {WAIVER_VERSION}</p>
                </div>
                <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 text-sm transition-colors ${waiverAccepted ? "border-accent bg-accent-ink" : errBorder(!!contactMsg && !waiverAccepted)}`}>
                  <input type="checkbox" checked={waiverAccepted} onChange={(e) => setWaiverAccepted(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#FF4D1C]" />
                  <span className="font-semibold text-slate">{WAIVER_CHECKBOX_LABEL}</span>
                </label>
              </div>

              {contactMsg && <p className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-center text-sm font-semibold text-red-600">{contactMsg}</p>}

              <div className="flex gap-2">
                <button onClick={() => setStage("details")} className="rounded-md border border-line2 px-4 py-4 text-sm font-semibold text-slate-soft transition-all hover:-translate-y-0.5 hover:border-slate-soft hover:text-slate">
                  ← Back
                </button>
                <button onClick={submit} disabled={submitting} className="flex-1 rounded-md bg-accent px-5 py-4 text-base font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-slate disabled:cursor-wait disabled:opacity-70">
                  {submitting ? "Submitting…" : waitlist ? "Join Waitlist" : "Confirm Booking"}
                </button>
              </div>
              <p className="text-center text-xs text-slate-soft">
                We use your details only to run this lesson safely — see our{" "}
                <a href="/privacy" target="_blank" rel="noopener" className="font-semibold text-slate underline hover:text-accent">Privacy Policy</a>.
              </p>
            </div>
          )}

          {/* ── 3) DONE ────────────────────────────────────────────────── */}
          {stage === "completed" && (
            <div className="space-y-4 px-8 py-14 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent-ink">
                <span className="font-heading text-2xl font-bold text-accent">✓</span>
              </div>
              <h2 className="font-heading text-2xl font-bold text-slate">{confirmation?.waitlist ? "You're on the Waitlist" : "Booking Requested"}</h2>
              {confirmation?.waitlist ? (
                <>
                  <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-soft">
                    {prettyDate(date)} is fully booked, so we&apos;ve put you on the waitlist. Your reference is #{confirmation.order_ref}.
                    {" "}If a spot opens up, we&apos;ll {confirmation.emailSent ? <>email you at <strong className="text-slate">{email}</strong></> : <>contact you on {phone}</>} with the payment details.
                  </p>
                  <div className="mx-auto max-w-md rounded-xl border border-accent bg-accent-ink px-4 py-3">
                    <p className="font-mono2 text-lg font-semibold text-slate">Nothing to pay now</p>
                    <p className="mt-1 text-xs text-slate-soft">Being on the waitlist doesn&apos;t guarantee a spot — please don&apos;t pay until we tell you a place is free.</p>
                  </div>
                </>
              ) : (<>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-soft">
                {confirmation?.emailSent
                  ? <>We&apos;ve emailed you the details and how to pay the full price (100%) to <strong className="text-slate">{email}</strong>. Your reference is #{confirmation.order_ref}.</>
                  : <>We&apos;ll confirm shortly{confirmation ? ` — your reference is #${confirmation.order_ref}` : ""}. We couldn&apos;t send the confirmation email right now — we&apos;ll contact you on {phone}.</>}
              </p>
              {confirmation && (
                <div className="mx-auto max-w-md rounded-xl border border-accent bg-accent-ink px-4 py-3">
                  <p className="font-mono2 text-lg font-semibold text-slate">
                    To pay (100%): <span className="text-accent">{confirmation.total.toLocaleString()} Rs</span>
                  </p>
                  <p className="mt-1 text-xs text-slate-soft">The full price is paid in advance — your booking is confirmed once the payment arrives.</p>
                </div>
              )}
              </>)}
              <button onClick={resetAll} className="mt-2 rounded-md bg-slate px-6 py-2.5 text-sm font-semibold text-white transition-all duration-200 hover:-translate-y-0.5 hover:bg-accent">
                Make Another Booking
              </button>
            </div>
          )}
        </div>
        <p className="mt-4 text-center font-mono2 text-[10px] uppercase tracking-widest text-slate-soft">
          <a href="/privacy" className="hover:text-accent">Privacy Policy</a>
        </p>
      </div>
    </div>
  );
}
