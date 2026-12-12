import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  Link,
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
} from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  Divider,
  InlineGrid,
  InlineStack,
  Layout,
  Modal,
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

interface ProductRow {
  id: string;
  title: string;
  handle: string;
  geoScore: number;
  issues: string[];
  isOptimized: boolean;
  aiSummary: string;
  faqs: Array<{ question: string; answer: string }>;
  schemaJsonLd: string;
}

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
    syncWarning,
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
      faqs: JSON.parse(r.faqJson || "[]") as Array<{
        question: string;
        answer: string;
      }>,
      schemaJsonLd: r.schemaJsonLd,
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "single");

  const settings = await prisma.shopSettings.upsert({
    where: { shop },
    update: {},
    create: { shop },
  });

  const limit = PLAN_LIMITS[settings.plan] ?? 5;
  const remaining = Math.max(0, limit - settings.optimizedCount);

  if (remaining <= 0) {
    return json(
      {
        error: `You have reached your ${settings.plan} plan limit (${limit} products). Upgrade to Starter ($19/mo) or Pro ($49/mo) in Plans & Billing.`,
        success: false,
      },
      { status: 403 }
    );
  }

  const allProducts = await fetchShopifyProducts(admin, 50);

  if (intent === "batch") {
    const unoptimized = allProducts
      .filter((p) => !p.hasGeoMetafield)
      .slice(0, Math.min(5, remaining));

    if (unoptimized.length === 0) {
      return json({
        success: true,
        message: "All visible products are already AI-optimized!",
      });
    }

    let count = 0;
    for (const target of unoptimized) {
      const llmOutput = await generateGeoOptimization(target);
      const schemaJsonLd = buildProductJsonLd({
        shopDomain: shop,
        product: target,
        aiSummary: llmOutput.aiSummary,
        faqs: llmOutput.faqs,
      });
      await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd);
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
      count += 1;
    }

    await prisma.shopSettings.update({
      where: { shop },
      data: { optimizedCount: { increment: count } },
    });

    return json({
      success: true,
      message: `Batch optimized ${count} products with AI and injected JSON-LD Schema!`,
    });
  }

  const productId = String(formData.get("productId") || "");
  if (!productId) {
    return json({ error: "Missing productId", success: false }, { status: 400 });
  }

  const target = allProducts.find((p) => p.id === productId);
  if (!target) {
    return json(
      { error: "Product not found in store", success: false },
      { status: 404 }
    );
  }

  const llmOutput = await generateGeoOptimization(target);
  const schemaJsonLd = buildProductJsonLd({
    shopDomain: shop,
    product: target,
    aiSummary: llmOutput.aiSummary,
    faqs: llmOutput.faqs,
  });

  await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd);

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

  const [previewItem, setPreviewItem] = useState<ProductRow | null>(null);

  const isSubmitting = navigation.state === "submitting";
  const activeIntent = navigation.formData?.get("intent");
  const activeProductId = navigation.formData?.get("productId");

  const unoptimizedCount = data.products.filter((p) => !p.isOptimized).length;

  const handleOptimize = (productId: string) => {
    const fd = new FormData();
    fd.append("intent", "single");
    fd.append("productId", productId);
    submit(fd, { method: "post" });
  };

  const handleBatchOptimize = () => {
    const fd = new FormData();
    fd.append("intent", "batch");
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title="AI Search Optimizer (GEO)"
      subtitle="Optimize your Shopify catalog for ChatGPT, Perplexity & AI Shopping"
      primaryAction={{
        content: `Batch Optimize (${Math.min(5, unoptimizedCount)})`,
        onAction: handleBatchOptimize,
        loading: isSubmitting && activeIntent === "batch",
        disabled: unoptimizedCount === 0 || isSubmitting,
      }}
    >
      <BlockStack gap="500">
        {actionData && "error" in actionData && actionData.error && (
          <Banner tone="critical" title="Plan limit reached">
            <p>
              {actionData.error}{" "}
              <Link to="/app/billing">Go to Plans &amp; Billing →</Link>
            </p>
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
                {data.optimizedCount} /{" "}
                {data.planLimit > 10000 ? "∞" : data.planLimit}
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
                  const loading =
                    isSubmitting &&
                    activeIntent === "single" &&
                    activeProductId === item.id;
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

                        <InlineStack gap="200">
                          {item.isOptimized && item.schemaJsonLd && (
                            <Button onClick={() => setPreviewItem(item)}>
                              Preview
                            </Button>
                          )}
                          <Button
                            variant={item.isOptimized ? "secondary" : "primary"}
                            loading={loading}
                            disabled={isSubmitting && !loading}
                            onClick={() => handleOptimize(item.id)}
                          >
                            {item.isOptimized
                              ? "Re-Optimize"
                              : "Optimize with AI"}
                          </Button>
                        </InlineStack>
                      </InlineStack>
                    </ResourceItem>
                  );
                }}
              />
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>

      <Modal
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        title={previewItem ? `AI GEO Preview: ${previewItem.title}` : ""}
        primaryAction={{
          content: "Close",
          onAction: () => setPreviewItem(null),
        }}
      >
        <Modal.Section>
          {previewItem && (
            <BlockStack gap="400">
              <BlockStack gap="100">
                <Text as="h3" variant="headingSm">
                  AI Shopping Summary
                </Text>
                <Text as="p" variant="bodyMd">
                  {previewItem.aiSummary || "N/A"}
                </Text>
              </BlockStack>

              <Divider />

              <BlockStack gap="200">
                <Text as="h3" variant="headingSm">
                  Generated FAQs ({previewItem.faqs.length})
                </Text>
                {previewItem.faqs.map((faq, idx) => (
                  <Box key={idx} padding="200" background="bg-surface-secondary" borderRadius="200">
                    <BlockStack gap="100">
                      <Text as="p" variant="bodyMd" fontWeight="semibold">
                        Q: {faq.question}
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        A: {faq.answer}
                      </Text>
                    </BlockStack>
                  </Box>
                ))}
              </BlockStack>

              <Divider />

              <BlockStack gap="100">
                <Text as="h3" variant="headingSm">
                  Injected JSON-LD Schema
                </Text>
                <pre
                  style={{
                    background: "#f6f6f7",
                    padding: "12px",
                    borderRadius: "8px",
                    overflowX: "auto",
                    fontSize: "11px",
                    maxHeight: "240px",
                  }}
                >
                  {previewItem.schemaJsonLd}
                </pre>
              </BlockStack>
            </BlockStack>
          )}
        </Modal.Section>
      </Modal>
    </Page>
  );
}
