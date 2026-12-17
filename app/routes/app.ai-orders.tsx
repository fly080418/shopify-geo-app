import { json, type ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { orderSummary } from "../services/order-attribution.server";

export async function action({ request }: ActionFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const headers = { "Cache-Control": "private, no-store" };
  try {
    return json(await orderSummary(admin), { headers });
  } catch (error) {
    if (error instanceof Response) throw error;
    return json({ unavailable: true }, { status: 502, headers });
  }
}
