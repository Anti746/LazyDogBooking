"use client";

import { BrandName } from "@/components/BrandName";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export default function AdminLoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const router = useRouter();

  // Where to go after signing in (e.g. the link in a new-booking email).
  // Only paths inside /admin are accepted, so the link can't send you elsewhere.
  function nextPath(): string {
    const next = new URLSearchParams(window.location.search).get("next") ?? "";
    return /^\/admin\/[A-Za-z0-9/_\-?=&.]*$/.test(next) && !next.startsWith("//") ? next : "/admin/calendar";
  }

  // Already signed in? Go straight there.
  useEffect(() => {
    fetch("/api/login", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => { if (d.authed) router.replace(nextPath()); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit() {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    setLoading(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "Incorrect password");
      return;
    }
    router.push(nextPath());
    router.refresh();
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-sand px-5">
      <div className="w-full max-w-sm rounded-card border border-line bg-paper p-8 shadow-sm">
        <h1 className="mb-1 text-3xl leading-[0.95] text-brown-dark"><BrandName twoLines /></h1>
        <p className="mb-6 text-ink-soft">Admin sign in</p>
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
          placeholder="Password"
          className="input mb-3"
          autoFocus
        />
        {error && <p className="mb-3 text-sm font-semibold text-rust">{error}</p>}
        <button onClick={submit} disabled={loading} className="w-full rounded-xl bg-brown py-3 font-bold text-white hover:bg-brown-dark disabled:opacity-50">
          {loading ? "…" : "Sign in"}
        </button>
      </div>
    </main>
  );
}
