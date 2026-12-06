"use client";

import { useState } from "react";
import Link from "next/link";
import { BrandName } from "@/components/BrandName";
import { KIDS_CLUB_AGE_MAX, KIDS_CLUB_AGE_MIN, SWIMMING_ABILITIES, type SwimmingAbility } from "@/lib/kids-club";

// ─────────────────────────────────────────────────────────────────────────────
// Kids Club admission form. Sent by email to the club only; the club calls
// the parent back on WhatsApp. Nothing is stored in the database.
// ─────────────────────────────────────────────────────────────────────────────

const AGE_OPTIONS = Array.from({ length: KIDS_CLUB_AGE_MAX - KIDS_CLUB_AGE_MIN + 1 }, (_, i) => KIDS_CLUB_AGE_MIN + i);

export default function KidsClubPage() {
  const [parentFirst, setParentFirst] = useState("");
  const [parentLast, setParentLast] = useState("");
  const [childName, setChildName] = useState("");
  const [childAge, setChildAge] = useState<number | "">("");
  const [swimming, setSwimming] = useState<SwimmingAbility | null>(null);
  const [whatsapp, setWhatsapp] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const missing =
    !parentFirst.trim() ? "the parent's first name"
    : !parentLast.trim() ? "the parent's last name"
    : !childName.trim() ? "the child's name"
    : childAge === "" ? "the child's age"
    : !swimming ? "the swimming ability"
    : whatsapp.replace(/\D/g, "").length < 8 ? "your WhatsApp number"
    : !privacy ? "the privacy consent"
    : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (missing) { setShowErrors(true); setError(`Please fill in ${missing}.`); return; }
    setSending(true); setError(null);
    try {
      const res = await fetch("/api/kids-club", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          parent_first_name: parentFirst, parent_last_name: parentLast, child_name: childName,
          child_age: childAge, swimming, whatsapp, privacy_accepted: privacy,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) { setError(data.error ?? "Something went wrong — please try again."); return; }
      setSent(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch {
      setError("No connection — please check your internet and try again.");
    } finally {
      setSending(false);
    }
  }

  function reset() {
    setChildName(""); setChildAge(""); setSwimming(null); setShowErrors(false); setError(null); setSent(false);
  }

  const fieldCls = "w-full rounded-md border bg-white px-3 py-2.5 text-sm text-slate outline-none transition-colors focus:border-accent";
  const labelCls = "mb-1.5 block font-mono2 text-[10px] font-semibold uppercase tracking-widest text-slate-soft";
  const border = (bad: boolean) => (showErrors && bad ? "border-red-400" : "border-line2");

  return (
    <div className="min-h-screen bg-surface font-sans2 text-slate">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-5 sm:py-10">
        <div className="overflow-hidden rounded-tl-[32px] rounded-br-[32px] border border-line2 bg-white">
          <div className="flex items-center justify-between gap-4 border-b border-line2 px-6 py-5">
            <div>
              <a href="/" className="block transition-colors hover:text-accent"><h1 className="text-[1.65rem] leading-[0.95] text-slate"><BrandName twoLines /></h1></a>
              <p className="mt-1 font-mono2 text-[10px] uppercase tracking-[0.2em] text-slate-soft">Goa · India</p>
            </div>
            <span className="shrink-0 text-right font-mono2 text-[11px] uppercase tracking-widest text-slate-soft">Kids Club</span>
          </div>

          {sent ? (
            <div className="space-y-5 p-8 text-center">
              <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-accent-ink text-2xl text-accent">✓</div>
              <h2 className="font-heading text-2xl font-bold">Thank you!</h2>
              <p className="mx-auto max-w-md text-sm leading-relaxed text-slate-soft">
                We&apos;ve received the admission form for <strong className="text-slate">{childName}</strong>. We&apos;ll call you on WhatsApp at{" "}
                <strong className="text-slate">{whatsapp}</strong> soon.
              </p>
              <div className="flex flex-col items-center gap-3 pt-2">
                <button onClick={reset} className="rounded-md bg-slate px-6 py-3 text-sm font-bold text-white hover:bg-accent">Add another child</button>
                <Link href="/" className="font-mono2 text-[11px] uppercase tracking-widest text-slate-soft hover:text-accent">← Back to home</Link>
              </div>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="space-y-6 p-6">
              <div>
                <h2 className="font-heading text-2xl font-bold">Kids Club Admission Form</h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-soft">
                  Fill in the form and leave us your WhatsApp number — <strong className="text-slate">we&apos;ll call you</strong> to talk everything through.
                </p>
              </div>

              <fieldset className="space-y-4">
                <legend className="mb-3 font-heading text-lg font-bold">Parent</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className={labelCls}>First name</span>
                    <input className={`${fieldCls} ${border(!parentFirst.trim())}`} value={parentFirst} onChange={(e) => setParentFirst(e.target.value)} maxLength={60} autoComplete="given-name" />
                  </label>
                  <label className="block">
                    <span className={labelCls}>Last name</span>
                    <input className={`${fieldCls} ${border(!parentLast.trim())}`} value={parentLast} onChange={(e) => setParentLast(e.target.value)} maxLength={60} autoComplete="family-name" />
                  </label>
                </div>
              </fieldset>

              <fieldset className="space-y-4">
                <legend className="mb-3 font-heading text-lg font-bold">Child</legend>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_8rem]">
                  <label className="block">
                    <span className={labelCls}>Child&apos;s name</span>
                    <input className={`${fieldCls} ${border(!childName.trim())}`} value={childName} onChange={(e) => setChildName(e.target.value)} maxLength={80} />
                  </label>
                  <label className="block">
                    <span className={labelCls}>Age</span>
                    <select className={`${fieldCls} ${border(childAge === "")}`} value={childAge} onChange={(e) => setChildAge(e.target.value ? Number(e.target.value) : "")}>
                      <option value="">—</option>
                      {AGE_OPTIONS.map((a) => <option key={a} value={a}>{a} years</option>)}
                    </select>
                  </label>
                </div>
                <div>
                  <span className={labelCls}>Swimming ability</span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {SWIMMING_ABILITIES.map((s) => (
                      <button
                        key={s.v}
                        type="button"
                        onClick={() => setSwimming(s.v)}
                        aria-pressed={swimming === s.v}
                        className={`rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors ${
                          swimming === s.v ? "border-accent bg-accent text-white" : `${border(!swimming)} text-slate hover:border-accent hover:text-accent`
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              </fieldset>

              <label className="block">
                <span className={labelCls}>Your WhatsApp number</span>
                <input
                  className={`${fieldCls} ${border(whatsapp.replace(/\D/g, "").length < 8)}`}
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="+91 …"
                  maxLength={30}
                />
                <span className="mt-1.5 block text-xs text-slate-soft">We&apos;ll call you on this number.</span>
              </label>

              <label className={`flex cursor-pointer items-start gap-3 rounded-xl border p-4 ${showErrors && !privacy ? "border-red-400" : "border-line2"}`}>
                <input type="checkbox" checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[#FF4D1C]" />
                <span className="text-sm text-slate-soft">
                  I&apos;m the child&apos;s parent or guardian and I agree that BEACH STREET SURF CLUB uses these details to contact me about the Kids Club — see our{" "}
                  <Link href="/privacy" className="font-semibold text-slate underline hover:text-accent">Privacy Policy</Link>.
                </span>
              </label>

              {error && <p className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

              <button
                type="submit"
                disabled={sending}
                className="block w-full rounded-md bg-accent px-5 py-4 text-center text-base font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-slate disabled:opacity-60"
              >
                {sending ? "Sending…" : "Send admission form"}
              </button>
            </form>
          )}
        </div>
        <p className="mt-4 text-center font-mono2 text-[10px] uppercase tracking-widest text-slate-soft">
          <Link href="/" className="hover:text-accent">Home</Link> · <Link href="/privacy" className="hover:text-accent">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}
