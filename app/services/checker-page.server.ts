import { listingUrl } from "./acquisition";
import { publicSiteUrl } from "./site-url";

export function checkerPage() {
  return { origin: publicSiteUrl(), listing: listingUrl(process.env.SHOPIFY_APP_STORE_URL) };
}
