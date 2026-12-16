import { connection } from "next/server";
import { authConfig, createSession, isHttps, passwordMatches, sameOrigin, SESSION_COOKIE } from "@/lib/server/auth";
import { UserError } from "@/lib/server/errors";
import { clearFailures, recordFailure, waitSeconds } from "@/lib/server/login-limit";

/**
 * Signs in with APP_PASSWORD and sets a signed, HttpOnly session cookie.
 * Repeated wrong passwords from one address are slowed down and then refused for a while.
 */

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/* Vercel's and Railway's proxies put the visitor's address first in X-Forwarded-For. */
const clientOf = (request: Request) =>
  request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "local";

export async function POST(request: Request) {
  await connection();
  const config = authConfig();
  if (config.mode === "misconfigured") return json({ error: `Access is not configured: ${config.problem}` }, 503);
  if (config.mode === "local") return json({ error: "No password is set: this copy opens only on the computer that runs it." }, 400);
  if (!sameOrigin(request, true)) return json({ error: "Requests from other sites are not accepted." }, 403);

  const client = clientOf(request);
  try {
    const wait = await waitSeconds(client, config.secret);
    if (wait) return json({ error: "Too many attempts. Try again in a few minutes." }, 429, { "Retry-After": String(wait) });

    let password: unknown;
    try {
      password = request.headers.get("content-type")?.includes("application/json") ? (await request.json())?.password : undefined;
    } catch {
      password = undefined;
    }

    if (!passwordMatches(config, password)) {
      await recordFailure(client, config.secret);
      await new Promise((resolve) => setTimeout(resolve, 600));
      return json({ error: "That password is not right." }, 401);
    }
    await clearFailures(client, config.secret);
  } catch (error) {
    /* The attempt counter is unavailable: refuse rather than allow unlimited guessing. */
    if (!(error instanceof UserError)) console.error(error);
    return json({ error: error instanceof UserError ? error.message : "Signing in is not available right now." }, 503);
  }

  const { token, maxAge } = createSession(config.secret);
  const secure = isHttps(request) ? "; Secure" : "";
  return json({ ok: true }, 200, {
    "Set-Cookie": `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax${secure}`,
  });
}
