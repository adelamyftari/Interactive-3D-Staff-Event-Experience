import "server-only";
import { connection } from "next/server";
import { UserError } from "./state.ts";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

/**
 * The employee data is only served to this computer, and only this application's own page
 * may change it. Another website open in the same browser cannot draw, read or edit anything.
 */
function refusal(request: Request, write: boolean): string | null {
  const host = request.headers.get("host") ?? "";
  const hostname = host.replace(/:\d+$/, "").replace(/^\[(.*)\]$/, "$1").toLowerCase();
  if (!LOCAL_HOSTS.has(hostname)) return "This page only works on the computer that runs it.";

  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return "Requests from other sites are not accepted.";
  if (!write) return null;

  const origin = request.headers.get("origin");
  try {
    if (!origin || new URL(origin).host !== host) return "Requests from other sites are not accepted.";
  } catch {
    return "Requests from other sites are not accepted.";
  }
  return null;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Runs a route at request time (never at build time), behind the local-only checks. */
export async function respond(request: Request, write: boolean, handler: () => Promise<unknown>): Promise<Response> {
  await connection();
  const refused = refusal(request, write);
  if (refused) return json({ error: refused }, 403);
  try {
    const result = await handler();
    return result instanceof Response ? result : json(result);
  } catch (error) {
    if (error instanceof UserError) return json({ error: error.message }, error.status);
    console.error(error);
    const message = error instanceof Error ? error.message : "Something went wrong on the local server.";
    return json({ error: message }, 500);
  }
}

/** Reads a JSON body, refusing anything else. */
export async function readJson(request: Request): Promise<Record<string, unknown>> {
  if (!request.headers.get("content-type")?.includes("application/json")) throw new UserError("Expected JSON.", 415);
  try {
    const body = await request.json();
    if (body && typeof body === "object") return body as Record<string, unknown>;
  } catch {
    /* Falls through to the error below. */
  }
  throw new UserError("The request could not be read.");
}
