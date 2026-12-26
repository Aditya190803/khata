import { NextResponse, type NextRequest } from "next/server";

// Login for the dashboard: DASHBOARD_PASSWORD, and DASHBOARD_USER (default "agency").
// A production server that takes real books (SYNC_TOKEN is set) refuses to show them
// without one. The sync endpoint is not matched below; it checks its own bearer token.

export function proxy(req: NextRequest) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password) {
    if (process.env.NODE_ENV === "production" && process.env.SYNC_TOKEN) {
      return new NextResponse("Set DASHBOARD_PASSWORD on the server to open the dashboard.", { status: 503 });
    }
    return NextResponse.next();
  }

  const user = process.env.DASHBOARD_USER ?? "agency";
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const [u, ...rest] = atob(header.slice(6)).split(":");
    if (u === user && rest.join(":") === password) return NextResponse.next();
  }
  return new NextResponse("Sign in to see the dashboard.", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Khata", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!api/tally/sync$|_next/static|_next/image|favicon.ico).*)"],
};
