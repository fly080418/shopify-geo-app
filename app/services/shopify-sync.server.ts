import type { ShopifyProductInput } from "./geo-analyzer.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> }
  ) => Promise<Response>;
};

const FETCH_PRODUCTS_QUERY = `#graphql
  query FetchProductsForGeo($first: Int!) {
    products(first: $first) {
      edges {
        node {
          id
          title
          handle
          description
          vendor
          productType
          tags
          featuredImage {
            url
          }
          priceRangeV2 {
            minVariantPrice {
              amount
              currencyCode
            }
          }
          metafield(namespace: "geo_optimizer", key: "schema_json_ld") {
            value
          }
        }
      }
    }
  }
`;

const SET_METAFIELD_MUTATION = `#graphql
  mutation SetGeoMetafield($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
        namespace
        key
      }
      userErrors {
        field
        message
      }
    }
  }
`;

export async function fetchShopifyProducts(
  admin: AdminGraphqlClient,
  limit = 50
): Promise<ShopifyProductInput[]> {
  const response = await admin.graphql(FETCH_PRODUCTS_QUERY, {
    variables: { first: limit },
  });
  const json = (await response.json()) as {
    data?: {
      products?: {
        edges?: Array<{
          node: {
            id: string;
            title: string;
            handle: string;
            description: string;
            vendor: string;
            productType: string;
            tags: string[];
            featuredImage?: { url: string } | null;
            priceRangeV2?: {
              minVariantPrice?: { amount: string; currencyCode: string };
            };
            metafield?: { value: string } | null;
          };
        }>;
      };
    };
  };

  const edges = json.data?.products?.edges || [];
  return edges.map(({ node }) => ({
    id: node.id,
    title: node.title,
    handle: node.handle,
    description: node.description || "",
    vendor: node.vendor || "",
    productType: node.productType || "",
    tags: node.tags || [],
    price: node.priceRangeV2?.minVariantPrice?.amount || "0.00",
    currencyCode: node.priceRangeV2?.minVariantPrice?.currencyCode || "USD",
    imageUrl: node.featuredImage?.url,
    hasGeoMetafield: Boolean(node.metafield?.value),
  }));
}

export async function saveGeoSchemaMetafield(
  admin: AdminGraphqlClient,
  productId: string,
  schemaJsonLd: string,
  faqs?: Array<{ question: string; answer: string }>
): Promise<void> {
  const metafields = [
    {
      ownerId: productId,
      namespace: "geo_optimizer",
      key: "schema_json_ld",
      type: "json",
      value: schemaJsonLd,
    },
  ];

  if (faqs && faqs.length > 0) {
    metafields.push({
      ownerId: productId,
      namespace: "geo_optimizer",
      key: "faqs_json",
      type: "json",
      value: JSON.stringify(faqs),
    });
  }

  const response = await admin.graphql(SET_METAFIELD_MUTATION, {
    variables: { metafields },
  });

  const json = (await response.json()) as {
    data?: {
      metafieldsSet?: {
        userErrors?: Array<{ field: string[]; message: string }>;
      };
    };
  };

  const errors = json.data?.metafieldsSet?.userErrors || [];
  if (errors.length > 0) {
    throw new Error(
      `Shopify metafieldsSet error: ${errors.map((e) => e.message).join("; ")}`
    );
  }
}

const FETCH_COLLECTIONS_QUERY = `#graphql
  query FetchCollectionsForLlms($first: Int!) {
    collections(first: $first) {
      edges {
        node {
          title
          handle
        }
      }
    }
  }
`;

export async function fetchShopifyCollections(
  admin: AdminGraphqlClient,
  limit = 25
): Promise<Array<{ title: string; handle: string }>> {
  try {
    const response = await admin.graphql(FETCH_COLLECTIONS_QUERY, {
      variables: { first: limit },
    });
    const json = (await response.json()) as {
      data?: {
        collections?: {
          edges?: Array<{ node: { title: string; handle: string } }>;
        };
      };
    };
    return (json.data?.collections?.edges || []).map((e) => e.node);
  } catch {
    return [];
  }
}
