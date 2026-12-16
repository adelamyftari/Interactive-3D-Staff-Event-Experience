import "server-only";
import { connection } from "next/server";
import { checkAccess, sameOrigin } from "./auth.ts";
import { storageProblem } from "./data-dir.ts";
import { UserError } from "./errors.ts";

/**
 * Every data endpoint: only for a signed-in visitor (or, without a password, this computer only),
 * only from this application's own pages, and only with persistent storage in place.
 */
function refusal(request: Request, write: boolean): { status: number; message: string } | null {
  const access = checkAccess(request);
  if (!access.ok) return { status: access.status, message: access.message };
  if (!sameOrigin(request, write)) return { status: 403, message: "Requests from other sites are not accepted." };
  const storage = storageProblem();
  if (storage) return { status: 503, message: storage };
  return null;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Runs a route at request time (never at build time), behind the access checks. */
export async function respond(request: Request, write: boolean, handler: () => Promise<unknown>): Promise<Response> {
  await connection();
  const refused = refusal(request, write);
  if (refused) return json({ error: refused.message }, refused.status);
  try {
    const result = await handler();
    return result instanceof Response ? result : json(result);
  } catch (error) {
    if (error instanceof UserError) return json({ error: error.message }, error.status);
    console.error(error);
    /* Database driver errors can name tables or servers: the page only gets a plain message. */
    const fromDriver = Boolean(error && typeof error === "object" && ("code" in error || "severity" in error));
    const message = error instanceof Error && !fromDriver ? error.message : "Something went wrong on the server.";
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
