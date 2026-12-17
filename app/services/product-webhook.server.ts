import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { enqueue } from "./product-queue";
import { runProductJob } from "./product-worker.server";

export async function receiveProductEvent(request: Request, kind: "create" | "update") {
  const { shop, topic, payload, admin } = await authenticate.webhook(request);
  if (topic !== (kind === "create" ? "PRODUCTS_CREATE" : "PRODUCTS_UPDATE"))
    return new Response("Unexpected topic", { status: 400 });
  if (!admin) return new Response(null, { status: 200 });
  const productId = String(payload.admin_graphql_api_id || "");
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(productId))
    return new Response("Missing product ID", { status: 400 });
  const event = request.headers.get("x-shopify-event-id") || request.headers.get("x-shopify-webhook-id");
  if (!event) return new Response("Missing event ID", { status: 400 });
  const key = await enqueue(prisma, shop, productId, kind, event);
  if (process.env.PRODUCT_QUEUE_ASYNC !== "true") {
    const state = await runProductJob(key);
    if (state !== "done") {
      const current = await prisma.productJob.findUnique({
        where: { eventKey: key },
        select: { state: true },
      });
      if (current?.state !== "done") return new Response("Product sync pending", { status: 503 });
    }
  }
  return new Response(null, { status: 200 });
}
