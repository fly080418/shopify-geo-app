import { createHash, timingSafeEqual } from "node:crypto";

/**
 * Pure token/cookie helpers shared by /admin, /check and /agency.
 * Kept dependency-free so they can be covered by unit tests without Prisma
 * or Shopify runtime configuration.
 */

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Constant-time string comparison (compares SHA-256 digests, no length leak). */
export function safeEqualText(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function adminSessionToken(secret: string): string {
  return sha256Hex(`rp-admin:${secret}`);
}

export function checkBypassToken(secret: string): string {
  return sha256Hex(`rp-check-bypass:${secret}`);
}

export function agencySessionToken(secret: string): string {
  return sha256Hex(`rp-agency:${secret}`);
}

export function agencyApiKeyHash(rawKey: string): string {
  return sha256Hex(`rp-agency-key:${rawKey}`);
}

export function readCookie(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${escaped}=([^;]+)`));
  if (!match) return "";
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

export function configuredAdminSecret(): string {
  const secret = (process.env.ADMIN_SECRET || "").trim();
  return secret.length >= 8 ? secret : "";
}

export function isAdminAuthorized(
  request: Request,
  secret = configuredAdminSecret()
): boolean {
  if (!secret) return false;
  const headerKey = request.headers.get("x-admin-secret") || "";
  if (headerKey && safeEqualText(headerKey, secret)) return true;
  const token = readCookie(request.headers.get("cookie"), "rp_admin_token");
  return Boolean(token) && safeEqualText(token, adminSessionToken(secret));
}

export function isCheckBypassAuthorized(
  request: Request,
  secret = configuredAdminSecret()
): boolean {
  if (!secret) return false;
  const token = readCookie(request.headers.get("cookie"), "rp_check_bypass");
  return Boolean(token) && safeEqualText(token, checkBypassToken(secret));
}

export function isAgencySuperAdmin(
  request: Request,
  secret = configuredAdminSecret()
): boolean {
  if (!secret) return false;
  const token = readCookie(request.headers.get("cookie"), "rp_agency_token");
  return Boolean(token) && safeEqualText(token, agencySessionToken(secret));
}
