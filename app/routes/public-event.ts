import type { ActionFunctionArgs } from "@remix-run/node";
import { MemoryRateLimiter } from "../services/rate-limit.server";
import { getTrustedClientIp } from "../services/check.server";
import { countPublic } from "../services/acquisition.server";
const limiter = new MemoryRateLimiter();

export async function action({ request }: ActionFunctionArgs) {
  const url = new URL(request.url);
  const event = url.searchParams.get("event");
  if (request.method !== "POST" || request.headers.get("origin") !== url.origin ||
    !limiter.consume(getTrustedClientIp(request), 60, 60000).allowed ||
    (event !== "landing" && event !== "checker" && event !== "report" && event !== "store"))
    return new Response(null, { status: 400 });
  await countPublic(event, request);
  return new Response(null, { status: 204 });
}
