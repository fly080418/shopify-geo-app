import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import { fetchShopifyProductById } from "../services/shopify-sync.server";
import { productForQuestions } from "../services/buyer-questions";

export async function loader({ request }: LoaderFunctionArgs) {
  const { admin } = await authenticate.admin(request);
  const productId = new URL(request.url).searchParams.get("productId") ?? "";
  const headers = { "Cache-Control": "private, no-store" };
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(productId))
    return json({ productId, product: null }, { status: 400, headers });
  try {
    const product = await fetchShopifyProductById(admin, productId);
    if (!product || product.id !== productId)
      return json({ productId, product: null }, { status: 404, headers });
    return json({ productId, product: productForQuestions(product) }, { headers });
  } catch (error) {
    if (error instanceof Response) throw error;
    return json({ productId, product: null }, { status: 502, headers });
  }
}
