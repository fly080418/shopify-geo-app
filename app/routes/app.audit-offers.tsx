import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { listOffers } from "../services/variant-pricing.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const params = new URL(request.url).searchParams;
  const productId = params.get("productId") ?? "";
  const country = params.get("country") ?? "";
  const headers = { "Cache-Control": "private, no-store" };
  try {
    return json(await listOffers(admin, productId, country, params.get("after")), { headers });
  } catch (err) {
    if (err instanceof Response) throw err;
    return json({ productId, country, error: "Unable to load Shopify prices. Retry or select another product." }, { status: 422, headers });
  }
}
