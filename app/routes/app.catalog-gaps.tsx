import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { fetchShopifyProductById } from "../services/shopify-sync.server";
import { catalogSignals } from "../services/catalog-gaps";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const params = new URL(request.url).searchParams;
  const productId = params.get("productId") || "";
  const checkId = params.get("checkId") || "";
  const headers = { "Cache-Control": "private, no-store" };
  const unavailable = (status: number) => json({ productId, checkId, signals: null }, { headers, status });
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(productId) || !checkId) return unavailable(400);
  try {
    const product = await fetchShopifyProductById(admin, productId);
    if (!product || product.id !== productId) return unavailable(404);
    return json({ productId, checkId, signals: catalogSignals(product) }, { headers });
  } catch (error) {
    if (error instanceof Response) throw error;
    return unavailable(502);
  }
}
