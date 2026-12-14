import { createHash } from "node:crypto";
import { isIP } from "node:net";

let lastUnknownIpWarnAt = 0;

function stripPortIfNeeded(raw: string): string {
  const s = raw.trim();
  if (isIP(s) !== 0) return s;
  // 处理 IPv4:port（如 1.2.3.4:5678）或 [IPv6]:port
  const ipv4Port = s.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4Port && isIP(ipv4Port[1]) !== 0) return ipv4Port[1];
  const ipv6Bracket = s.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (ipv6Bracket && isIP(ipv6Bracket[1]) !== 0) return ipv6Bracket[1];
  return "";
}

export function getTrustedClientIp(request: Request): string {
  // Cloud Run 直连 (*.run.app) 会将真实客户端 IP 追加到 X-Forwarded-For 最右端
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const candidate = stripPortIfNeeded(parts[parts.length - 1] || "");
    if (candidate) return candidate;
  }
  const realIp = stripPortIfNeeded(request.headers.get("x-real-ip") || "");
  if (realIp) return realIp;
  const now = Date.now();
  if (now - lastUnknownIpWarnAt > 60_000) {
    lastUnknownIpWarnAt = now;
    console.warn("[/check] Could not extract valid client IP from headers; falling back to 'unknown' bucket");
  }
  return "unknown";
}

export function hashIpForDay(ip: string, today: string): string {
  const salt = process.env.PUBLIC_CHECK_IP_SALT || process.env.SHOPIFY_API_SECRET;
  if (!salt || salt.trim().length < 8) {
    throw new Error("Missing PUBLIC_CHECK_IP_SALT or SHOPIFY_API_SECRET for IP hashing.");
  }
  return createHash("sha256").update(`${today}:${ip}:${salt}`).digest("hex").slice(0, 24);
}
