import Link from "next/link";
import { DEFAULT_KIDS_AGE_LIMIT, DEFAULT_KIDS_PRICE, GROUP_DISCOUNT_MIN_ADULTS, TIME_SLOTS } from "@/lib/booking";
import { BrandName } from "@/components/BrandName";
import { getCourse } from "@/lib/db";

// ─────────────────────────────────────────────────────────────────────────────
// Landing page (the QR code points here): photo, the two lessons with their
// live prices from the database, and a button to the booking form at /book.
// ─────────────────────────────────────────────────────────────────────────────

// Prices come from Admin → Settings, so always render with the current values.
export const dynamic = "force-dynamic";

const DEFAULT_ADULT_PRICE = 3000;

async function lessonPrices() {
  try {
    const c = await getCourse();
    return { adult: c.price, kids: c.kids_price, ageLimit: c.kids_age_limit };
  } catch {
    // Database unreachable — still show the page with the standard prices.
    return { adult: DEFAULT_ADULT_PRICE, kids: DEFAULT_KIDS_PRICE, ageLimit: DEFAULT_KIDS_AGE_LIMIT };
  }
}

const rs = (n: number) => `${n.toLocaleString("en-IN")} Rs`;

export default async function LandingPage() {
  const p = await lessonPrices();

  const lessons = [
    { name: "Adult Lesson", who: `Age ${p.ageLimit} and over`, price: p.adult, unit: "per person" },
    { name: "Kids Lesson", who: `Children under ${p.ageLimit}`, price: p.kids, unit: "per child" },
  ];

  return (
    <div className="min-h-screen bg-surface font-sans2 text-slate">
      <div className="mx-auto max-w-2xl px-4 py-8 sm:px-5 sm:py-10">
        <div className="overflow-hidden rounded-tl-[32px] rounded-br-[32px] border border-line2 bg-white">
          {/* ── Hero ─────────────────────────────────────────────────────── */}
          <div className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/hero.jpg"
              alt="Surf students carrying their boards to the sea in Goa"
              width={1800}
              height={1200}
              className="aspect-[4/3] w-full object-cover sm:aspect-[3/2]"
            />
            <div className="absolute inset-0 bg-[linear-gradient(to_bottom,rgba(20,23,26,0.55),rgba(20,23,26,0.05)_50%,transparent)]" />
            <div className="absolute inset-x-0 top-0 px-[22px] py-5">
              <h1 className="text-[2rem] leading-[0.95] text-white drop-shadow-[0_2px_6px_rgba(0,0,0,0.35)] sm:text-[2.8rem]"><BrandName twoLines /></h1>
              <p className="mt-2 font-mono2 text-[11px] uppercase tracking-[0.2em] text-white/80">Goa · India</p>
            </div>
          </div>

          <div className="space-y-6 p-6">
            {/* ── Lessons ──────────────────────────────────────────────────── */}
            <div>
              <p className="mb-3 font-mono2 text-[10px] font-semibold uppercase tracking-widest text-slate-soft">Our lessons</p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {lessons.map((l) => (
                  <div key={l.name} className="rounded-xl border border-line2 bg-surface p-5 transition-colors hover:border-accent">
                    <p className="font-heading text-xl font-bold">{l.name}</p>
                    <p className="mt-0.5 text-sm text-slate-soft">{l.who}</p>
                    <p className="mt-4 font-mono2 text-2xl font-semibold text-accent">{rs(l.price)}</p>
                    <p className="font-mono2 text-[11px] uppercase tracking-widest text-slate-soft">{l.unit}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* ── Practical info ───────────────────────────────────────────── */}
            <ul className="space-y-2 rounded-xl border border-line2 p-4 text-sm text-slate-soft">
              <li><span className="font-semibold text-slate">Lesson times:</span> {TIME_SLOTS.join(" or ")} every day</li>
              <li><span className="font-semibold text-slate">Groups:</span> 10% off the Adult Lessons when {GROUP_DISCOUNT_MIN_ADULTS}+ people aged {p.ageLimit}+ book together</li>
              <li><span className="font-semibold text-slate">Families:</span> book adults and kids together — the right lesson is picked from each person&apos;s age</li>
            </ul>

            <Link
              href="/book"
              className="block w-full rounded-md bg-accent px-5 py-4 text-center text-base font-bold text-white transition-all duration-150 hover:-translate-y-0.5 hover:bg-slate"
            >
              Book a lesson →
            </Link>

            {/* ── Kids Club ─────────────────────────────────────────────────── */}
            <Link
              href="/kids-club"
              className="flex items-center justify-between gap-4 rounded-xl border border-line2 p-5 transition-colors hover:border-accent"
            >
              <span>
                <span className="block font-heading text-xl font-bold">Kids Club</span>
                <span className="mt-0.5 block text-sm text-slate-soft">Fill in the admission form — we&apos;ll call you on WhatsApp.</span>
              </span>
              <span className="shrink-0 font-mono2 text-xs font-semibold uppercase tracking-widest text-accent">Apply →</span>
            </Link>
          </div>
        </div>
        <p className="mt-4 text-center font-mono2 text-[10px] uppercase tracking-widest text-slate-soft">
          <Link href="/privacy" className="hover:text-accent">Privacy Policy</Link>
        </p>
      </div>
    </div>
  );
}
