import { NextResponse, type NextRequest } from "next/server";
import { checkAccess } from "./lib/server/auth.ts";

/**
 * The first gate in front of every page and API route (each API route checks again itself).
 * Without a valid session: pages go to /login, API calls get 401 and no data.
 */

const OPEN_PATHS = new Set(["/login", "/api/login", "/api/logout", "/api/health"]);

const noStore = (response: NextResponse) => {
  response.headers.set("Cache-Control", "no-store");
  return response;
};

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const access = checkAccess(request);

  if (OPEN_PATHS.has(pathname)) {
    /* Already signed in: the login page has nothing to offer. */
    if (pathname === "/login" && access.ok) return noStore(NextResponse.redirect(new URL("/", request.url)));
    return NextResponse.next();
  }
  if (access.ok) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return noStore(NextResponse.json({ error: access.message }, { status: access.status }));
  }
  if (access.login) {
    const login = new URL("/login", request.url);
    if (pathname !== "/") login.searchParams.set("next", pathname + search);
    return noStore(NextResponse.redirect(login));
  }
  return noStore(new NextResponse(access.message, { status: access.status, headers: { "Content-Type": "text/plain; charset=utf-8" } }));
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
