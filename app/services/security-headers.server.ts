/**
 * Security headers shared by public routes and private consoles.
 * The embedded Shopify admin app keeps using Shopify's own boundary headers
 * (frame-ancestors for *.myshopify.com / admin.shopify.com) and only adds the
 * framing-safe hardening headers below.
 */

export const PUBLIC_CSP = [
  "default-src 'self'",
  "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com",
  "img-src 'self' data: https:",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self' 'unsafe-inline'",
  "connect-src 'self' https:",
  "font-src 'self' data:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

export function publicPageHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": PUBLIC_CSP,
    ...extra,
  };
}

export function privatePageHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return publicPageHeaders({ "Cache-Control": "private, no-store, max-age=0", ...extra });
}

/** Adds hardening headers onto existing Headers (used by the embedded Shopify app boundary). */
export function hardenHeaders(headers: Headers): Headers {
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Cache-Control", "private, no-store, max-age=0");
  return headers;
}
