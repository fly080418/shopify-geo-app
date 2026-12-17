import { createHash, timingSafeEqual } from "node:crypto";
import { json } from "@remix-run/node";

function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function isAuthorized(request: Request): Response | null {
  const expected = (process.env.CRON_SECRET || "").trim();
  if (expected.length < 8) {
    return json({ ok: false, error: "CRON_SECRET is not configured on the server." }, { status: 503 });
  }
  const url = new URL(request.url);
  const auth = request.headers.get("authorization") || "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  const provided = request.headers.get("x-cron-secret") || bearer || url.searchParams.get("secret") || "";
  if (!provided || !safeEqual(provided, expected)) {
    return json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }
  return null;
}
