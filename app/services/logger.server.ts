import { randomBytes } from "node:crypto";

/**
 * Structured single-line JSON logger + minimal Sentry envelope reporter.
 * - Logs go to stdout/stderr as JSON lines so Cloud Logging can index fields.
 * - When SENTRY_DSN is configured, errors are also sent to Sentry over its
 *   Envelope HTTP API (no extra npm dependency, server-side only).
 */

type LogLevel = "debug" | "info" | "warn" | "error";

export function sentryEnabled(): boolean {
  return Boolean((process.env.SENTRY_DSN || "").trim());
}

export function parseSentryDsn(dsn: string): { key: string; projectId: string; host: string; protocol: string } | null {
  try {
    const url = new URL(dsn.trim());
    const key = url.username;
    const projectId = url.pathname.replace(/^\/+/, "").split("/")[0];
    if (!key || !projectId || !url.host) return null;
    return { key, projectId, host: url.host, protocol: url.protocol };
  } catch {
    return null;
  }
}

function serialize(entry: Record<string, unknown>): string {
  return JSON.stringify(entry, (_key, value) => {
    if (typeof value === "bigint") return value.toString();
    if (value instanceof Error) return { name: value.name, message: value.message };
    return value;
  });
}

export function log(level: LogLevel, message: string, fields: Record<string, unknown> = {}): void {
  const line = serialize({ ts: new Date().toISOString(), level, msg: message, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const logInfo = (message: string, fields: Record<string, unknown> = {}) => log("info", message, fields);
export const logWarn = (message: string, fields: Record<string, unknown> = {}) => log("warn", message, fields);

export function buildSentryEnvelope(
  error: Error,
  scope: string,
  fields: Record<string, unknown>,
  eventId: string,
  now = Date.now()
): string {
  const stackFrames = (error.stack || "")
    .split("\n")
    .slice(1, 9)
    .map((line) => ({ filename: line.trim().slice(0, 300) }));
  const event = {
    event_id: eventId,
    timestamp: now / 1000,
    platform: "node",
    level: "error",
    environment: process.env.NODE_ENV || "production",
    release: process.env.SENTRY_RELEASE || undefined,
    logger: "rankpulse",
    tags: { scope },
    exception: {
      values: [
        {
          type: error.name || "Error",
          value: error.message || String(error),
          stacktrace: stackFrames.length ? { frames: stackFrames } : undefined,
        },
      ],
    },
    extra: fields,
  };
  const body = serialize(event);
  const header = serialize({ event_id: eventId, sent_at: new Date(now).toISOString() });
  const itemHeader = serialize({ type: "event", content_type: "application/json", length: Buffer.byteLength(body) });
  return `${header}\n${itemHeader}\n${body}\n`;
}

async function reportToSentry(error: Error, scope: string, fields: Record<string, unknown>): Promise<void> {
  const dsn = (process.env.SENTRY_DSN || "").trim();
  if (!dsn) return;
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return;
  try {
    const eventId = randomBytes(16).toString("hex");
    const envelope = buildSentryEnvelope(error, scope, fields, eventId);
    const url = `${parsed.protocol}//${parsed.host}/api/${parsed.projectId}/envelope/`;
    const auth = `Sentry sentry_version=7, sentry_client=rankpulse-logger/1.0, sentry_key=${parsed.key}`;
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/x-sentry-envelope", "X-Sentry-Auth": auth },
      body: envelope,
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Never let observability failures break the request path.
  }
}

export function logError(scope: string, error: unknown, fields: Record<string, unknown> = {}): void {
  const err = error instanceof Error ? error : new Error(String(error));
  log("error", `${scope}: ${err.message}`, {
    scope,
    errorName: err.name,
    stack: err.stack?.split("\n").slice(0, 8).join("\n"),
    ...fields,
  });
  void reportToSentry(err, scope, fields);
}
