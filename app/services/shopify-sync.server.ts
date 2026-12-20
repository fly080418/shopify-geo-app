import type { ShopifyProductInput } from "./geo-analyzer.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> }
  ) => Promise<Response>;
};

const FETCH_PRODUCTS_QUERY = `#graphql
  query FetchProductsForGeo($first: Int!, $after: String) {
    products(first: $first, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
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
            id
            url
            altText
          }
          featuredMedia {
            id
          }
          totalInventory
          tracksInventory
          variantsCount {
            count
          }
          options {
            name
            optionValues {
              name
            }
          }
          variants(first: 100) {
            edges {
              node {
                sku
                inventoryPolicy
              }
            }
          }
          priceRangeV2 {
            minVariantPrice {
              amount
              currencyCode
            }
            maxVariantPrice {
              amount
              currencyCode
            }
          }
          metafield(namespace: "$app:geo", key: "schema_json_ld") {
            value
          }
          legacySchema: metafield(namespace: "geo_optimizer", key: "schema_json_ld") {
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

type ShopifyOptionNode = {
  name?: string | null;
  optionValues?: Array<{ name?: string | null }> | null;
};

/**
 * Map Shopify product options (e.g. Size / Color / Material) to structured spec facts
 * used in Product JSON-LD so AI agents can read real attributes instead of guessing.
 */
function deriveSpecFacts(options?: ShopifyOptionNode[] | null): {
  material?: string;
  size?: string;
  color?: string;
} {
  const specs: { material?: string; size?: string; color?: string } = {};
  for (const opt of options || []) {
    const name = (opt.name || "").trim().toLowerCase();
    const values = (opt.optionValues || [])
      .map((v) => (v.name || "").trim())
      .filter(Boolean);
    if (values.length === 0) continue;
    const joined = values.slice(0, 20).join(", ");
    if (!specs.size && /\bsize\b|尺寸|尺码/.test(name)) specs.size = joined;
    else if (!specs.color && /\bcolou?r\b|颜色/.test(name)) specs.color = joined;
    else if (!specs.material && /\bmaterial\b|fabric|材质|面料/.test(name)) specs.material = joined;
  }
  return specs;
}

export async function fetchShopifyProductsPage(
  admin: AdminGraphqlClient,
  limit = 50,
  after?: string | null
): Promise<{
  products: ShopifyProductInput[];
  hasNextPage: boolean;
  endCursor: string | null;
}> {
  const response = await admin.graphql(FETCH_PRODUCTS_QUERY, {
    variables: { first: limit, after: after || null },
  });
  const json = (await response.json()) as {
    data?: {
      products?: {
        pageInfo?: { hasNextPage: boolean; endCursor: string | null };
        edges?: Array<{
          node: {
            id: string;
            title: string;
            handle: string;
            description: string;
            vendor: string;
            productType: string;
            tags: string[];
            featuredImage?: {
              id?: string;
              url: string;
              altText?: string | null;
            } | null;
            featuredMedia?: {
              id: string;
            } | null;
            totalInventory?: number | null;
            tracksInventory?: boolean | null;
            variantsCount?: { count: number } | null;
            options?: ShopifyOptionNode[] | null;
            variants?: {
              edges?: Array<{ node: { sku?: string | null; inventoryPolicy?: string | null } }>;
            };
            priceRangeV2?: {
              minVariantPrice?: { amount: string; currencyCode: string };
              maxVariantPrice?: { amount: string; currencyCode: string };
            };
            metafield?: { value: string } | null;
        legacySchema?: { value: string } | null;
          };
        }>;
      };
    };
    errors?: Array<{ message: string }>;
  };

  if (json.errors && json.errors.length > 0) {
    throw new Error(
      `Shopify GraphQL fetchShopifyProducts error: ${json.errors.map((e) => e.message).join("; ")}`
    );
  }

  const edges = json.data?.products?.edges || [];
  const pageInfo = json.data?.products?.pageInfo;
  const products = edges.map(({ node }) => {
    const variantNodes = (node.variants?.edges || []).map((e) => e.node);
    const firstSku = variantNodes.find((v) => v.sku)?.sku || undefined;
    const allowsBackorder = variantNodes.some((v) => v.inventoryPolicy === "CONTINUE");
    const inStock =
      allowsBackorder ||
      node.tracksInventory === false ||
      node.totalInventory === null ||
      node.totalInventory === undefined ||
      node.totalInventory > 0;
    const specFacts = deriveSpecFacts(node.options);
    return {
      id: node.id,
      title: node.title,
      handle: node.handle,
      description: node.description || "",
      vendor: node.vendor || "",
      productType: node.productType || "",
      tags: node.tags || [],
      price: node.priceRangeV2?.minVariantPrice?.amount || "0.00",
      maxPrice: node.priceRangeV2?.maxVariantPrice?.amount,
      currencyCode: node.priceRangeV2?.minVariantPrice?.currencyCode || "USD",
      sku: firstSku,
      ...specFacts,
      inStock,
      variantCount: node.variantsCount?.count || variantNodes.length || 1,
      imageUrl: node.featuredImage?.url,
      imageId: node.featuredMedia?.id || node.featuredImage?.id,
      imageAltText: node.featuredImage?.altText || "",
      hasGeoMetafield: Boolean(node.metafield?.value || node.legacySchema?.value),
    };
  });

  return {
    products,
    hasNextPage: Boolean(pageInfo?.hasNextPage),
    endCursor: pageInfo?.endCursor || null,
  };
}

export async function fetchShopifyProducts(
  admin: AdminGraphqlClient,
  limit = 50
): Promise<ShopifyProductInput[]> {
  const { products } = await fetchShopifyProductsPage(admin, limit, null);
  return products;
}

export async function fetchShopifyProductById(
  admin: AdminGraphqlClient,
  productId: string
): Promise<ShopifyProductInput | null> {
  const res = await admin.graphql(
    `#graphql
      query FetchSingleProductForGeo($id: ID!) {
        product(id: $id) {
          id
          title
          handle
          description
          vendor
          productType
          tags
          featuredImage {
            id
            url
            altText
          }
          featuredMedia {
            id
          }
          totalInventory
          tracksInventory
          variantsCount {
            count
          }
          options {
            name
            optionValues {
              name
            }
          }
          variants(first: 100) {
            edges {
              node {
                sku
                inventoryPolicy
              }
            }
          }
          priceRangeV2 {
            minVariantPrice {
              amount
              currencyCode
            }
            maxVariantPrice {
              amount
              currencyCode
            }
          }
          metafield(namespace: "$app:geo", key: "schema_json_ld") {
            value
          }
          legacySchema: metafield(namespace: "geo_optimizer", key: "schema_json_ld") {
            value
          }
        }
      }
    `,
    { variables: { id: productId } }
  );
  const json = (await res.json()) as {
    data?: {
      product?: {
        id: string;
        title: string;
        handle: string;
        description: string;
        vendor: string;
        productType: string;
        tags: string[];
        featuredImage?: { id?: string; url: string; altText?: string | null } | null;
        featuredMedia?: { id: string } | null;
        totalInventory?: number | null;
        tracksInventory?: boolean | null;
        variantsCount?: { count: number } | null;
        options?: ShopifyOptionNode[] | null;
        variants?: {
          edges?: Array<{ node: { sku?: string | null; inventoryPolicy?: string | null } }>;
        };
        priceRangeV2?: {
          minVariantPrice?: { amount: string; currencyCode: string };
          maxVariantPrice?: { amount: string; currencyCode: string };
        };
        metafield?: { value: string } | null;
        legacySchema?: { value: string } | null;
      } | null;
    };
    errors?: Array<{ message: string }>;
  };
  if (json.errors && json.errors.length > 0) {
    throw new Error(
      `Shopify GraphQL fetchShopifyProductById error: ${json.errors.map((e) => e.message).join("; ")}`
    );
  }
  const node = json.data?.product;
  if (!node) return null;
  const variantNodes = (node.variants?.edges || []).map((e) => e.node);
  const firstSku = variantNodes.find((v) => v.sku)?.sku || undefined;
  const allowsBackorder = variantNodes.some((v) => v.inventoryPolicy === "CONTINUE");
  const inStock =
    allowsBackorder ||
    node.tracksInventory === false ||
    node.totalInventory === null ||
    node.totalInventory === undefined ||
    node.totalInventory > 0;
  const specFacts = deriveSpecFacts(node.options);
  return {
    id: node.id,
    title: node.title,
    handle: node.handle,
    description: node.description || "",
    vendor: node.vendor || "",
    productType: node.productType || "",
    tags: node.tags || [],
    price: node.priceRangeV2?.minVariantPrice?.amount || "0.00",
    maxPrice: node.priceRangeV2?.maxVariantPrice?.amount,
    currencyCode: node.priceRangeV2?.minVariantPrice?.currencyCode || "USD",
    sku: firstSku,
    ...specFacts,
    inStock,
    variantCount: node.variantsCount?.count || variantNodes.length || 1,
    imageUrl: node.featuredImage?.url,
    imageId: node.featuredMedia?.id || node.featuredImage?.id,
    imageAltText: node.featuredImage?.altText || "",
    hasGeoMetafield: Boolean(node.metafield?.value || node.legacySchema?.value),
  };
}

/**
 * 获取店铺真实对外主域名（如 www.mybrand.com），失败时返回 null（绝不把 myshopify 锁死进 DB）
 */
export async function fetchShopPrimaryDomain(
  admin: AdminGraphqlClient
): Promise<string | null> {
  try {
    const res = await admin.graphql(`#graphql
      query FetchShopPrimaryDomain {
        shop {
          primaryDomain {
            host
          }
        }
      }
    `);
    const json = (await res.json()) as {
      data?: { shop?: { primaryDomain?: { host?: string } } };
    };
    return json.data?.shop?.primaryDomain?.host || null;
  } catch {
    return null;
  }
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
      namespace: "$app:geo",
      key: "schema_json_ld",
      type: "json",
      value: schemaJsonLd,
    },
  ];

  if (faqs && faqs.length > 0) {
    metafields.push({
      ownerId: productId,
      namespace: "$app:geo",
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

  if (!response.ok || !json.data?.metafieldsSet) throw new Error("Shopify did not confirm metafieldsSet");
  const errors = json.data.metafieldsSet.userErrors || [];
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

const UPDATE_PRODUCT_MEDIA_ALT_MUTATION = `#graphql
  mutation UpdateProductImageAlt($productId: ID!, $media: [UpdateMediaInput!]!) {
    productUpdateMedia(productId: $productId, media: $media) {
      media {
        id
        alt
      }
      mediaUserErrors {
        field
        message
      }
    }
  }
`;

/**
 * 将 AI 生成的视觉检索优化 Alt-Text 自动写回商品主图（仅需 write_products 权限）
 */
export async function updateProductImageAltText(
  admin: AdminGraphqlClient,
  productId: string,
  mediaId: string | undefined,
  altText: string
): Promise<void> {
  if (!mediaId || !altText.trim()) return;
  try {
    const res = await admin.graphql(UPDATE_PRODUCT_MEDIA_ALT_MUTATION, {
      variables: {
        productId,
        media: [{ id: mediaId, alt: altText.trim().slice(0, 125) }],
      },
    });
    const json = (await res.json()) as {
      data?: {
        productUpdateMedia?: {
          mediaUserErrors?: Array<{ message: string }>;
        };
      };
    };
    const errs = json.data?.productUpdateMedia?.mediaUserErrors || [];
    if (errs.length > 0) {
      console.error("productUpdateMedia userErrors:", errs);
    }
  } catch (err) {
    console.error("updateProductImageAltText skipped:", err);
  }
}

const CREATE_PRODUCT_MEDIA_MUTATION = `#graphql
  mutation AddProductMediaFromUrl($productId: ID!, $media: [CreateMediaInput!]!) {
    productCreateMedia(productId: $productId, media: $media) {
      media {
        id
        status
      }
      mediaUserErrors {
        field
        message
      }
    }
  }
`;

/**
 * 将 AI Image Studio 生成的高清商品图直接追加到 Shopify 商品相册
 */
export async function addProductMediaFromUrl(
  admin: AdminGraphqlClient,
  productId: string,
  imageUrl: string,
  altText: string
): Promise<void> {
  const res = await admin.graphql(CREATE_PRODUCT_MEDIA_MUTATION, {
    variables: {
      productId,
      media: [
        {
          originalSource: imageUrl,
          alt: altText.trim().slice(0, 125),
          mediaContentType: "IMAGE",
        },
      ],
    },
  });
  const json = (await res.json()) as {
    data?: {
      productCreateMedia?: {
        mediaUserErrors?: Array<{ message: string }>;
      };
    };
  };
  const errs = json.data?.productCreateMedia?.mediaUserErrors || [];
  if (errs.length > 0) {
    throw new Error(
      `Shopify productCreateMedia error: ${errs.map((e) => e.message).join("; ")}`
    );
  }
}
