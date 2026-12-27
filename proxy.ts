import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, hasLogin, isSession } from "@/lib/session";

// Everything needs a sign-in except the landing page, the sign-in page and the public files
// left out below. The sync endpoint is left out too, because it checks its own bearer token.
// A production server that takes real books (SYNC_TOKEN is set) refuses to show them
// without a password.

const PUBLIC = new Set(["/", "/login", "/api/health"]);

export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (PUBLIC.has(pathname)) return NextResponse.next();
  if (!hasLogin()) {
    if (process.env.NODE_ENV === "production" && process.env.SYNC_TOKEN) {
      return new NextResponse("Set DASHBOARD_PASSWORD on the server to open the dashboard.", { status: 503 });
    }
    return NextResponse.next();
  }
  if (isSession(req.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (req.method !== "GET" && req.method !== "HEAD") return new NextResponse("Sign in first.", { status: 401 });

  const login = req.nextUrl.clone();
  login.pathname = "/login";
  login.search = pathname === "/overview" ? "" : `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!api/tally/sync$|_next/static|_next/image|icon\\.svg$|shots/).*)"],
};
