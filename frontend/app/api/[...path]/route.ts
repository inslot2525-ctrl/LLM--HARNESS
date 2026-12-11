import type { NextRequest } from "next/server";

/*
 * Server-side proxy for every backend call. The browser only ever talks to /api/* on
 * this origin, so:
 *  - the backend URL and the optional HARNESS_API_KEY never reach the browser,
 *  - CORS is not needed,
 *  - long requests (scoring, deep scans) and SSE streams are not cut off by the
 *    ~30s timeout of next.config rewrites.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300; // seconds; raise on hosting plans that allow longer functions

const BACKEND_URL = (process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");
const ALLOWED_ROOTS = new Set(["analyze", "attacks", "score", "redteam", "defend", "certificate", "firewall", "history", "health"]);

type RouteContext = { params: Promise<{ path: string[] }> };

async function proxy(request: NextRequest, context: RouteContext): Promise<Response> {
  const { path } = await context.params;
  if (!path?.length || !ALLOWED_ROOTS.has(path[0])) {
    return Response.json({ detail: "Not found" }, { status: 404 });
  }

  const target = `${BACKEND_URL}/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
  const headers = new Headers({ "content-type": request.headers.get("content-type") ?? "application/json" });
  if (process.env.HARNESS_API_KEY) headers.set("x-api-key", process.env.HARNESS_API_KEY);
  const forwardedFor = request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip");
  if (forwardedFor) headers.set("x-forwarded-for", forwardedFor);

  let upstream: Response;
  try {
    upstream = await fetch(target, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
      cache: "no-store",
      signal: request.signal, // a closed browser tab cancels the backend work too
    });
  } catch {
    if (request.signal.aborted) return new Response(null, { status: 499 });
    return Response.json(
      { detail: `Could not reach the backend at ${BACKEND_URL}. Start it with uvicorn, or set BACKEND_URL.` },
      { status: 502 },
    );
  }

  const responseHeaders = new Headers({
    "content-type": upstream.headers.get("content-type") ?? "application/json",
    "cache-control": "no-cache, no-transform",
  });
  const retryAfter = upstream.headers.get("retry-after");
  if (retryAfter) responseHeaders.set("retry-after", retryAfter);
  if (responseHeaders.get("content-type")?.includes("text/event-stream")) {
    responseHeaders.set("x-accel-buffering", "no");
  }
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export { proxy as GET, proxy as POST };
