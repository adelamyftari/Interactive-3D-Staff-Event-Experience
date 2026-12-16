import { connection } from "next/server";
import { authConfig, createSession, isHttps, passwordMatches, sameOrigin, SESSION_COOKIE } from "@/lib/server/auth";

/**
 * Signs in with APP_PASSWORD and sets a signed, HttpOnly session cookie.
 * Repeated wrong passwords from one address are slowed down and then refused for a while.
 */

const WINDOW_MS = 15 * 60_000;
const MAX_FAILURES = 10;
const failures = new Map<string, { count: number; since: number }>();

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/* Railway's proxy puts the visitor's address first in X-Forwarded-For. */
const clientOf = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "local";

function blocked(client: string, now: number): number {
  const entry = failures.get(client);
  if (!entry || now - entry.since > WINDOW_MS) return 0;
  return entry.count >= MAX_FAILURES ? Math.ceil((entry.since + WINDOW_MS - now) / 1000) : 0;
}

function recordFailure(client: string, now: number) {
  const entry = failures.get(client);
  if (!entry || now - entry.since > WINDOW_MS) failures.set(client, { count: 1, since: now });
  else entry.count += 1;
  if (failures.size > 5000) failures.clear();
}

export async function POST(request: Request) {
  await connection();
  const config = authConfig();
  if (config.mode === "misconfigured") return json({ error: `Access is not configured: ${config.problem}` }, 503);
  if (config.mode === "local") return json({ error: "No password is set: this copy opens only on the computer that runs it." }, 400);
  if (!sameOrigin(request, true)) return json({ error: "Requests from other sites are not accepted." }, 403);

  const client = clientOf(request);
  const now = Date.now();
  const wait = blocked(client, now);
  if (wait) return json({ error: "Too many attempts. Try again in a few minutes." }, 429, { "Retry-After": String(wait) });

  let password: unknown;
  try {
    password = request.headers.get("content-type")?.includes("application/json") ? (await request.json())?.password : undefined;
  } catch {
    password = undefined;
  }

  if (!passwordMatches(config, password)) {
    recordFailure(client, now);
    await new Promise((resolve) => setTimeout(resolve, 600));
    return json({ error: "That password is not right." }, 401);
  }

  failures.delete(client);
  const { token, maxAge } = createSession(config.secret, now);
  const secure = isHttps(request) ? "; Secure" : "";
  return json({ ok: true }, 200, {
    "Set-Cookie": `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`,
  });
}
