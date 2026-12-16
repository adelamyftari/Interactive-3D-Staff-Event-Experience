import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { isHosted } from "./data-dir.ts";

/**
 * Who may open the presentation and its data.
 *
 * - Password mode, when APP_PASSWORD is set (required on Vercel and Railway, which refuse to serve without it): every page and every data
 *   endpoint needs a signed session cookie, given after the password is entered on /login.
 * - Local mode, when it is not: as before, only this computer (localhost) may open it.
 *
 * Shared by the proxy (src/proxy.ts) and by every API route, so a route is protected even if the
 * proxy were bypassed.
 */

export const SESSION_COOKIE = "lsm_session";
export const SESSION_HOURS = 12;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

export type AuthConfig =
  | { mode: "password"; password: string; secret: string }
  | { mode: "local" }
  | { mode: "misconfigured"; problem: string };

export function authConfig(): AuthConfig {
  const password = process.env.APP_PASSWORD ?? "";
  const secret = process.env.SESSION_SECRET ?? "";
  if (!password) {
    if (secret) return { mode: "misconfigured", problem: "SESSION_SECRET is set but APP_PASSWORD is not." };
    /* A deployment is reachable from the internet: it never runs without a password. */
    if (isHosted()) return { mode: "misconfigured", problem: "set APP_PASSWORD and SESSION_SECRET in the project's environment variables." };
    return { mode: "local" };
  }
  if (password.length < 10) return { mode: "misconfigured", problem: "APP_PASSWORD must be at least 10 characters." };
  if (secret.length < 32) return { mode: "misconfigured", problem: "SESSION_SECRET must be set to at least 32 random characters." };
  return { mode: "password", password, secret };
}

export const hostnameOf = (host: string): string => host.replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1").toLowerCase();
export const isLocalHost = (host: string): boolean => LOCAL_HOSTS.has(hostnameOf(host));

const sign = (secret: string, payload: string) => createHmac("sha256", secret).update(payload).digest("base64url");

/** A session that ends after SESSION_HOURS: "v1.<expiry>.<signature>". */
export function createSession(secret: string, now = Date.now()): { token: string; maxAge: number } {
  const expires = now + SESSION_HOURS * 3_600_000;
  const payload = `v1.${expires}`;
  return { token: `${payload}.${sign(secret, payload)}`, maxAge: SESSION_HOURS * 3600 };
}

export function verifySession(secret: string, token: string | undefined, now = Date.now()): boolean {
  if (!token) return false;
  const match = /^(v1\.(\d{13}))\.([\w-]{43})$/.exec(token);
  if (!match) return false;
  const expected = Buffer.from(sign(secret, match[1]));
  const given = Buffer.from(match[3]);
  return expected.length === given.length && timingSafeEqual(expected, given) && Number(match[2]) > now;
}

/** Compared as fixed-length digests, so the time taken says nothing about the password. */
export function passwordMatches(config: Extract<AuthConfig, { mode: "password" }>, input: unknown): boolean {
  if (typeof input !== "string" || input.length > 512) return false;
  const digest = (value: string) => createHash("sha256").update(value, "utf8").digest();
  return timingSafeEqual(digest(input), digest(config.password));
}

const cookieValue = (header: string | null, name: string): string | undefined => {
  for (const part of (header ?? "").split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) return rest.join("=");
  }
  return undefined;
};

export type Access = { ok: true } | { ok: false; status: 401 | 403 | 503; message: string; login: boolean };

/** Whether this request may see the presentation and its data. */
export function checkAccess(request: Request): Access {
  const config = authConfig();
  if (config.mode === "misconfigured") return { ok: false, status: 503, message: `Access is not configured: ${config.problem}`, login: false };
  if (config.mode === "password") {
    return verifySession(config.secret, cookieValue(request.headers.get("cookie"), SESSION_COOKIE))
      ? { ok: true }
      : { ok: false, status: 401, message: "Please sign in.", login: true };
  }
  return isLocalHost(request.headers.get("host") ?? "")
    ? { ok: true }
    : { ok: false, status: 403, message: "This page only works on the computer that runs it. To open it from another address, set APP_PASSWORD and SESSION_SECRET.", login: false };
}

/** Only this application's own pages may send it requests (stops other websites acting for a signed-in browser). */
export function sameOrigin(request: Request, write: boolean): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return false;
  if (!write) return true;
  const origin = request.headers.get("origin");
  if (!origin) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  /* Behind Railway's proxy the public host arrives as Host and X-Forwarded-Host. */
  const hosts = [request.headers.get("host"), request.headers.get("x-forwarded-host")].filter(Boolean).map((host) => host!.split(",")[0].trim().toLowerCase());
  return hosts.includes(originHost);
}

/** Whether the visitor reached us over HTTPS (directly or through Railway's proxy). */
export const isHttps = (request: Request): boolean =>
  request.headers.get("x-forwarded-proto")?.split(",")[0].trim() === "https" || new URL(request.url).protocol === "https:";
