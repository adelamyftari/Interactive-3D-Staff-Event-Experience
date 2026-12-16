import { connection } from "next/server";

/** For Railway's health check: says only that the server is up. No data, no configuration details. */
export async function GET() {
  await connection();
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
