type Admin = {
  graphql(query: string, options: { variables: Record<string, unknown> }): Promise<Response>;
};

type Money = { amount: string; currencyCode: string };
type Variant = {
  id: string;
  title: string;
  sku: string | null;
  product: { id: string };
  contextualPricing: { price: Money; compareAtPrice: Money | null };
};

const fields = `
  id title sku product { id }
  contextualPricing(context: $context) {
    price { amount currencyCode }
    compareAtPrice { amount currencyCode }
  }`;

function variables(productId: string, country: string) {
  if (!/^gid:\/\/shopify\/Product\/\d+$/.test(productId)) throw new Error("Select a valid product.");
  if (country && !/^(US|CA|GB|AU|DE|FR|ES|IT|JP|CN)$/.test(country)) throw new Error("Unsupported country.");
  return { context: country ? { country } : {} };
}

function normalize(node: Variant, productId: string, country: string) {
  if (node.product.id !== productId) throw new Error("Variant does not belong to this product.");
  const { price, compareAtPrice } = node.contextualPricing;
  if (!price?.amount || !Number.isFinite(Number(price.amount)) || !price.currencyCode)
    throw new Error("Shopify did not return a price for this selection.");
  const sku = node.sku?.trim() || "";
  return {
    variantId: node.id, country, sku,
    variantLabel: [node.title, sku].filter(Boolean).join(" · "),
    price: price.amount, maxPrice: price.amount, currencyCode: price.currencyCode,
    compareAtPrice: compareAtPrice?.currencyCode === price.currencyCode ? compareAtPrice.amount : undefined,
  };
}

export async function listOffers(admin: Admin, productId: string, country: string, after: string | null) {
  const response = await admin.graphql(`#graphql
    query AuditVariants($id: ID!, $context: ContextualPricingContext!, $after: String) {
      product(id: $id) {
        variants(first: 50, after: $after) {
          nodes { ${fields} }
          pageInfo { hasNextPage endCursor }
        }
      }
    }`, { variables: { ...variables(productId, country), id: productId, after } });
  const body = await response.json() as {
    errors?: unknown[];
    data?: { product?: { variants: { nodes: Variant[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } };
  };
  const page = body.data?.product?.variants;
  if (body.errors?.length || !page) throw new Error("Unable to read variants from Shopify.");
  return {
    productId, country, offers: page.nodes.map(node => normalize(node, productId, country)),
    next: page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null,
  };
}

export async function readOffer(admin: Admin, productId: string, variantId: string, country: string) {
  if (!/^gid:\/\/shopify\/ProductVariant\/\d+$/.test(variantId)) throw new Error("Select a valid variant.");
  const response = await admin.graphql(`#graphql
    query CurrentOffer($id: ID!, $context: ContextualPricingContext!) {
      productVariant(id: $id) { ${fields} }
    }`, { variables: { ...variables(productId, country), id: variantId } });
  const body = await response.json() as { errors?: unknown[]; data?: { productVariant?: Variant } };
  const variant = body.data?.productVariant;
  if (body.errors?.length || variant?.id !== variantId) throw new Error("Variant unavailable. Refresh the selection.");
  return normalize(variant, productId, country);
}
