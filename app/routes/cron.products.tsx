import { json, type ActionFunctionArgs } from "@remix-run/node";
import prisma from "../db.server";
import { isAuthorized } from "../services/cron-auth.server";
import { runProductJob } from "../services/product-worker.server";

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const denied = isAuthorized(request);
  if (denied) return denied;
  const stopAt = Date.now() + 40_000;
  const counts = { done: 0, pending: 0, failed: 0 };
  for (let n = 0; n < 20 && Date.now() < stopAt; n++) {
    const result = await runProductJob();
    if (result === "idle") break;
    counts[result]++;
  }
  await prisma.productJob.deleteMany({
    where: { state: "done", updatedAt: { lt: new Date(Date.now() - 30 * 86400_000) } },
  });
  return json(counts);
}
