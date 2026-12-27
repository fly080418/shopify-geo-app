export const DEFAULT_SITE_URL = "https://rankpulsegeo.com";

// Resolve on the server. Pass the result through loader data for client-side navigation.
export function siteUrl(value = process.env.SHOPIFY_APP_URL): string {
  const configured = value?.trim();
  if (!configured) return DEFAULT_SITE_URL;
  const url = new URL(configured);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Expected an HTTP(S) origin for SHOPIFY_APP_URL");
  }
  return url.origin;
}

export function publicSiteUrl(value = process.env.PUBLIC_SITE_URL): string {
  const configured = value?.trim();
  if (!configured) return DEFAULT_SITE_URL;
  const url = new URL(configured);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    return DEFAULT_SITE_URL;
  }
  return url.origin;
}
