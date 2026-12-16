"use client";

import { useState, type FormEvent } from "react";

/* Only a path on this site: never an address elsewhere ("//other.site", "/\other.site"). */
const safeNext = (value: string | null) => (value && /^\/(?![/\\])/.test(value) ? value : "/");

export function LoginForm() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !password) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        cache: "no-store",
        body: JSON.stringify({ password }),
      });
      if (response.ok) {
        window.location.replace(safeNext(new URLSearchParams(window.location.search).get("next")));
        return;
      }
      const body = await response.json().catch(() => null);
      setError(body?.error ?? "Signing in did not work. Please try again.");
    } catch {
      setError("The server could not be reached.");
    }
    setPassword("");
    setBusy(false);
  }

  return (
    <form onSubmit={submit} className="mt-12" noValidate>
      <label htmlFor="password" className="block text-[12px] font-semibold tracking-[0.16em] text-ink-3 uppercase">
        Password
      </label>
      <input
        id="password"
        type="password"
        autoComplete="current-password"
        autoFocus
        required
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "login-error" : undefined}
        className="mt-3 w-full border-0 border-b border-line-strong bg-transparent py-2 text-[17px] text-ink outline-none transition-colors focus:border-brass focus-visible:outline-none"
      />
      <p id="login-error" role="alert" className="mt-3 min-h-[1.25rem] text-[13px] text-[#e0a3ad]">
        {error}
      </p>
      <button type="submit" disabled={busy || !password} className="winner-action is-primary mt-6 !px-7 !py-2.5 text-[12px] font-semibold tracking-[0.16em] disabled:opacity-50">
        {busy ? "Signing in" : "Sign in"}
      </button>
    </form>
  );
}
