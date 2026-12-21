import { listingUrl } from "./acquisition";
import { siteUrl } from "./site-url";

export function checkerPage() {
  return { origin: siteUrl(), listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL) };
}
