import { connection } from "next/server";
import { isHttps, sameOrigin, SESSION_COOKIE } from "@/lib/server/auth";

/** Ends the session on this browser. */
export async function POST(request: Request) {
  await connection();
  if (!sameOrigin(request, true)) {
    return Response.json({ error: "Requests from other sites are not accepted." }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }
  const secure = isHttps(request) ? "; Secure" : "";
  return Response.json({ ok: true }, {
    headers: { "Cache-Control": "no-store", "Set-Cookie": `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure}` },
  });
}
