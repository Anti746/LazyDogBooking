import { NextResponse } from "next/server";
import { parseKidsClubApplication } from "@/lib/kids-club";
import { sendKidsClubEmail } from "@/lib/email";
import { rateLimit } from "@/lib/rate-limit";

// POST — public: Kids Club admission form. Only emailed to the club (the
// owner calls the parent back on WhatsApp); nothing is stored.
export async function POST(request: Request) {
  if (!rateLimit(request, "kids-club", 5, 10 * 60_000)) {
    return NextResponse.json({ error: "Too many attempts — please try again in a few minutes." }, { status: 429 });
  }
  const body = await request.json().catch(() => null);
  if (!body || body.privacy_accepted !== true) return NextResponse.json({ error: "Please agree to the privacy policy." }, { status: 400 });
  const application = parseKidsClubApplication(body);
  if (typeof application === "string") return NextResponse.json({ error: application }, { status: 400 });

  const result = await sendKidsClubEmail(application).catch((e) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
  if (!result.ok) {
    console.error("KIDS CLUB EMAIL FAILED:", result.error);
    return NextResponse.json({ error: "Sorry, we couldn't send your form right now. Please try again, or message us on WhatsApp." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
