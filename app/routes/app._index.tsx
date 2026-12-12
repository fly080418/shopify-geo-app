import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  ProgressBar,
  ResourceItem,
  ResourceList,
  Text,
} from "@shopify/polaris";
import { authenticate, PLAN_LIMITS } from "../shopify.server";
import prisma from "../db.server";
import {
  auditProductGeo,
  buildProductJsonLd,
} from "../services/geo-analyzer.server";
import {
  fetchShopifyProducts,
  saveGeoSchemaMetafield,
} from "../services/shopify-sync.server";
import { generateGeoOptimization } from "../services/llm-optimizer.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  const settings = await prisma.shopSettings.upsert({
    where: { shop },
    update: {},
    create: { shop },
  });

  let shopifyProducts: Awaited<ReturnType<typeof fetchShopifyProducts>> = [];
  let syncWarning = "";
  try {
    shopifyProducts = await fetchShopifyProducts(admin, 50);
  } catch (err) {
    if (err instanceof Response) {
      const bodyText = await err.text().catch(() => "");
      console.error("Failed to fetch Shopify products (HTTP):", err.status, bodyText);
      syncWarning = `Shopify API ${err.status}: ${bodyText}`;
    } else {
      console.error("Failed to fetch Shopify products:", err);
      syncWarning = err instanceof Error ? err.message : String(err);
    }
  }

  // 同步并审计每个商品
  const records = await Promise.all(
    shopifyProducts.map(async (p) => {
      const audit = auditProductGeo(p);
      return prisma.productGeoRecord.upsert({
        where: { shop_productId: { shop, productId: p.id } },
        update: {
          title: p.title,
          handle: p.handle,
          geoScore: audit.score,
          issuesJson: JSON.stringify(audit.issues),
          isOptimized: p.hasGeoMetafield,
        },
        create: {
          shop,
          productId: p.id,
          title: p.title,
          handle: p.handle,
          geoScore: audit.score,
          issuesJson: JSON.stringify(audit.issues),
          isOptimized: p.hasGeoMetafield,
        },
      });
    })
  );

  const avgScore =
    records.length > 0
      ? Math.round(
          records.reduce((acc, r) => acc + r.geoScore, 0) / records.length
        )
      : 0;
  const optimizedTotal = records.filter((r) => r.isOptimized).length;
  const planLimit = PLAN_LIMITS[settings.plan] ?? 5;

  return json({
    shop,
    plan: settings.plan,
    planLimit,
    optimizedCount: settings.optimizedCount,
    avgScore,
    optimizedTotal,
    totalProducts: records.length,
    products: records.map((r) => ({
      id: r.productId,
      title: r.title,
      handle: r.handle,
      geoScore: r.geoScore,
      issues: JSON.parse(r.issuesJson) as string[],
      isOptimized: r.isOptimized,
      aiSummary: r.aiSummary,
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const productId = String(formData.get("productId") || "");

  if (!productId) {
    return json({ error: "Missing productId", success: false }, { status: 400 });
  }

  const settings = await prisma.shopSettings.upsert({
    where: { shop },
    update: {},
    create: { shop },
  });

  const limit = PLAN_LIMITS[settings.plan] ?? 5;
  if (settings.optimizedCount >= limit) {
    return json(
      {
        error: `You have reached your ${settings.plan} plan limit (${limit} products). Please upgrade in Plans & Billing.`,
        success: false,
      },
      { status: 403 }
    );
  }

  const allProducts = await fetchShopifyProducts(admin, 50);
  const target = allProducts.find((p) => p.id === productId);
  if (!target) {
    return json({ error: "Product not found in store", success: false }, { status: 404 });
  }

  // 1. 调用 LLM 生成 AI 搜索摘要与 FAQ
  const llmOutput = await generateGeoOptimization(target);

  // 2. 构建 JSON-LD Schema 并写入 Shopify Metafield
  const schemaJsonLd = buildProductJsonLd({
    shopDomain: shop,
    product: target,
    aiSummary: llmOutput.aiSummary,
    faqs: llmOutput.faqs,
  });

  await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd);

  // 3. 重新计算分数并落库
  const newAudit = auditProductGeo({ ...target, hasGeoMetafield: true });
  await prisma.productGeoRecord.upsert({
    where: { shop_productId: { shop, productId: target.id } },
    update: {
      geoScore: newAudit.score,
      issuesJson: JSON.stringify(newAudit.issues),
      aiSummary: llmOutput.aiSummary,
      faqJson: JSON.stringify(llmOutput.faqs),
      schemaJsonLd,
      isOptimized: true,
      lastOptimizedAt: new Date(),
    },
    create: {
      shop,
      productId: target.id,
      title: target.title,
      handle: target.handle,
      geoScore: newAudit.score,
      issuesJson: JSON.stringify(newAudit.issues),
      aiSummary: llmOutput.aiSummary,
      faqJson: JSON.stringify(llmOutput.faqs),
      schemaJsonLd,
      isOptimized: true,
      lastOptimizedAt: new Date(),
    },
  });

  await prisma.shopSettings.update({
    where: { shop },
    data: { optimizedCount: { increment: 1 } },
  });

  return json({
    success: true,
    message: `Optimized "${target.title}" and injected JSON-LD Schema!`,
  });
};

export default function GeoDashboard() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();

  const isSubmitting = navigation.state === "submitting";
  const activeProductId = navigation.formData?.get("productId");

  const handleOptimize = (productId: string) => {
    const fd = new FormData();
    fd.append("productId", productId);
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title="AI Search Optimizer (GEO)"
      subtitle="Optimize your Shopify catalog for ChatGPT, Perplexity & AI Shopping"
    >
      <BlockStack gap="500">
        {actionData && "error" in actionData && actionData.error && (
          <Banner tone="critical" title="Action required">
            <p>{actionData.error}</p>
          </Banner>
        )}

        {actionData && "message" in actionData && actionData.message && (
          <Banner tone="success" title="Optimization complete">
            <p>{actionData.message}</p>
          </Banner>
        )}

        <InlineGrid columns={{ xs: 1, sm: 3 }} gap="400">
          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingSm" tone="subdued">
                Store GEO Score
              </Text>
              <Text as="p" variant="heading2xl">
                {data.avgScore} / 100
              </Text>
              <ProgressBar
                progress={data.avgScore}
                tone={data.avgScore >= 75 ? "success" : "highlight"}
              />
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingSm" tone="subdued">
                AI-Ready Products
              </Text>
              <Text as="p" variant="heading2xl">
                {data.optimizedTotal} / {data.totalProducts}
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Injected with Product + FAQ JSON-LD
              </Text>
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="200">
              <Text as="h2" variant="headingSm" tone="subdued">
                Current Plan ({data.plan})
              </Text>
              <Text as="p" variant="heading2xl">
                {data.optimizedCount} / {data.planLimit > 10000 ? "∞" : data.planLimit}
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Monthly AI optimizations used
              </Text>
            </BlockStack>
          </Card>
        </InlineGrid>

        <Layout>
          <Layout.Section>
            <Card padding="0">
              <Box padding="400">
                <Text as="h2" variant="headingMd">
                  Product GEO Audit &amp; One-Click Optimization
                </Text>
              </Box>
              <ResourceList
                resourceName={{ singular: "product", plural: "products" }}
                items={data.products}
                renderItem={(item) => {
                  const loading = isSubmitting && activeProductId === item.id;
                  return (
                    <ResourceItem id={item.id} onClick={() => {}}>
                      <InlineStack align="space-between" blockAlign="center">
                        <BlockStack gap="100">
                          <InlineStack gap="200" blockAlign="center">
                            <Text as="h3" variant="bodyMd" fontWeight="bold">
                              {item.title}
                            </Text>
                            <Badge
                              tone={
                                item.geoScore >= 80
                                  ? "success"
                                  : item.geoScore >= 50
                                    ? "attention"
                                    : "critical"
                              }
                            >
                              {`Score: ${item.geoScore}`}
                            </Badge>
                            {item.isOptimized && (
                              <Badge tone="info">Schema Active</Badge>
                            )}
                          </InlineStack>
                          {item.issues.length > 0 ? (
                            <Text as="p" variant="bodySm" tone="subdued">
                              Issues: {item.issues.join(" • ")}
                            </Text>
                          ) : (
                            <Text as="p" variant="bodySm" tone="success">
                              Ready for ChatGPT &amp; Perplexity citations
                            </Text>
                          )}
                        </BlockStack>

                        <Button
                          variant={item.isOptimized ? "secondary" : "primary"}
                          loading={loading}
                          onClick={() => handleOptimize(item.id)}
                        >
                          {item.isOptimized ? "Re-Optimize" : "Optimize with AI"}
                        </Button>
                      </InlineStack>
                    </ResourceItem>
                  );
                }}
              />
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
