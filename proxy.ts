import { NextResponse, type NextRequest } from "next/server";

// Optional login for the dashboard. Set DASHBOARD_PASSWORD (and DASHBOARD_USER,
// default "agency") to turn it on. The sync endpoint uses its own bearer token.

export function proxy(req: NextRequest) {
  const password = process.env.DASHBOARD_PASSWORD;
  if (!password || req.nextUrl.pathname.startsWith("/api/tally/")) return NextResponse.next();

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
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
