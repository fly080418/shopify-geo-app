import { useMemo, useState } from "react";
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
  EmptyState,
  IndexTable,
  InlineGrid,
  InlineStack,
  Layout,
  Modal,
  Page,
  ProgressBar,
  Tabs,
  Text,
  TextField,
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
      console.error(
        "Failed to fetch Shopify products (HTTP):",
        err.status,
        bodyText
      );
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
    hasLlmsTxt: Boolean(settings.llmsTxtContent),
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
  const [selectedTab, setSelectedTab] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [copied, setCopied] = useState(false);

  const isSubmitting = navigation.state === "submitting";
  const activeIntent = navigation.formData?.get("intent");
  const activeProductId = navigation.formData?.get("productId");

  const unoptimizedCount = data.products.filter((p) => !p.isOptimized).length;

  const filteredProducts = useMemo(() => {
    return data.products.filter((p) => {
      if (selectedTab === 1 && p.isOptimized) return false;
      if (selectedTab === 2 && !p.isOptimized) return false;
      if (
        searchQuery.trim() &&
        !p.title.toLowerCase().includes(searchQuery.trim().toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [data.products, selectedTab, searchQuery]);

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

  const handleCopySchema = async () => {
    if (!previewItem?.schemaJsonLd) return;
    await navigator.clipboard.writeText(previewItem.schemaJsonLd);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const scoreTone =
    data.avgScore >= 80
      ? "success"
      : data.avgScore >= 55
        ? "attention"
        : "critical";

  const scoreLabel =
    data.avgScore >= 80
      ? "AI-Ready"
      : data.avgScore >= 55
        ? "Needs Optimization"
        : "Low Visibility";

  const tabs = [
    { id: "all", content: `All (${data.totalProducts})` },
    { id: "pending", content: `Needs Work (${unoptimizedCount})` },
    { id: "ready", content: `AI-Ready (${data.optimizedTotal})` },
  ];

  const rowMarkup = filteredProducts.map((item, index) => {
    const loading =
      isSubmitting && activeIntent === "single" && activeProductId === item.id;

    return (
      <IndexTable.Row id={item.id} key={item.id} position={index}>
        <IndexTable.Cell>
          <InlineStack gap="300" blockAlign="center" wrap={false}>
            <span className={`rp-prod-avatar ${item.isOptimized ? "ready" : ""}`}>
              {(item.title || "P").slice(0, 1).toUpperCase()}
            </span>
            <BlockStack gap="050">
              <Text variant="bodyMd" fontWeight="semibold" as="span">
                {item.title}
              </Text>
              <Text variant="bodySm" tone="subdued" as="span">
                /products/{item.handle}
              </Text>
            </BlockStack>
          </InlineStack>
        </IndexTable.Cell>

        <IndexTable.Cell>
          <Box width="120px">
            <BlockStack gap="100">
              <InlineStack align="space-between">
                <Text variant="bodySm" fontWeight="medium" as="span">
                  {item.geoScore}/100
                </Text>
              </InlineStack>
              <ProgressBar
                progress={item.geoScore}
                size="small"
                tone={item.geoScore >= 80 ? "success" : "highlight"}
              />
            </BlockStack>
          </Box>
        </IndexTable.Cell>

        <IndexTable.Cell>
          {item.isOptimized ? (
            <Badge tone="success">Schema Active</Badge>
          ) : (
            <Badge tone="attention">Not Optimized</Badge>
          )}
        </IndexTable.Cell>

        <IndexTable.Cell>
          <Box maxWidth="260px">
            {item.issues.length > 0 ? (
              <Text variant="bodySm" tone="subdued" as="p" truncate>
                {item.issues[0]}
                {item.issues.length > 1
                  ? ` (+${item.issues.length - 1} more)`
                  : ""}
              </Text>
            ) : (
              <Text variant="bodySm" tone="success" as="p">
                Ready for ChatGPT &amp; Perplexity
              </Text>
            )}
          </Box>
        </IndexTable.Cell>

        <IndexTable.Cell>
          <InlineStack gap="200" align="end">
            {item.isOptimized && item.schemaJsonLd && (
              <Button size="slim" onClick={() => setPreviewItem(item)}>
                Preview
              </Button>
            )}
            <Button
              size="slim"
              variant={item.isOptimized ? "secondary" : "primary"}
              loading={loading}
              disabled={isSubmitting && !loading}
              onClick={() => handleOptimize(item.id)}
            >
              {item.isOptimized ? "Re-Optimize" : "Optimize"}
            </Button>
          </InlineStack>
        </IndexTable.Cell>
      </IndexTable.Row>
    );
  });

  return (
    <Page
      title="RankPulse: AI SEO & GEO"
      titleMetadata={<Badge tone={scoreTone}>{scoreLabel}</Badge>}
      subtitle="Optimize your Shopify catalog for ChatGPT, Perplexity & AI Shopping"
      primaryAction={{
        content: `Batch Optimize (${Math.min(5, unoptimizedCount)})`,
        onAction: handleBatchOptimize,
        loading: isSubmitting && activeIntent === "batch",
        disabled: unoptimizedCount === 0 || isSubmitting,
      }}
      secondaryActions={[
        { content: "Configure llms.txt", url: "/app/llms" },
        { content: "Plans & Billing", url: "/app/billing" },
      ]}
    >
      <BlockStack gap="500">
        {actionData && "error" in actionData && actionData.error && (
          <Banner tone="critical" title="Plan limit reached">
            <p>
              {actionData.error}{" "}
              <Link to="/app/billing">Upgrade your plan →</Link>
            </p>
          </Banner>
        )}

        {actionData && "message" in actionData && actionData.message && (
          <Banner tone="success" title="Optimization complete">
            <p>{actionData.message}</p>
          </Banner>
        )}

        {/* C 风格：Semrush / Ahrefs 专业 SEO 数据可视化双栏看板 */}
        <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
          {/* 左卡：GEO 健康度环形仪表盘 + 4 维度诊断条 */}
          <div className="rp-kpi-card" style={{ padding: "24px" }}>
            <BlockStack gap="400">
              <InlineStack align="space-between" blockAlign="center">
                <BlockStack gap="050">
                  <Text as="h2" variant="headingMd">
                    GEO Site Health Overview
                  </Text>
                  <Text as="p" variant="bodySm" tone="subdued">
                    Real-time AI search readiness across {data.totalProducts} products
                  </Text>
                </BlockStack>
                <Badge tone={scoreTone}>{scoreLabel}</Badge>
              </InlineStack>

              <InlineStack gap="600" blockAlign="center" wrap>
                {/* 专业大号环形健康度图 */}
                <div style={{ position: "relative", width: 120, height: 120, flexShrink: 0 }}>
                  <svg width="120" height="120" viewBox="0 0 120 120">
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="none"
                      stroke="#f1f5f9"
                      strokeWidth="12"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r="50"
                      fill="none"
                      stroke={
                        data.avgScore >= 80
                          ? "#10b981"
                          : data.avgScore >= 55
                            ? "#f59e0b"
                            : "#ef4444"
                      }
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={`${Math.round((data.avgScore / 100) * 314)} 314`}
                      transform="rotate(-90 60 60)"
                    />
                  </svg>
                  <div
                    style={{
                      position: "absolute",
                      inset: 0,
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <span style={{ fontSize: "30px", fontWeight: 800, color: "#0f172a", lineHeight: 1 }}>
                      {data.avgScore}%
                    </span>
                    <span style={{ fontSize: "11px", color: "#64748b", marginTop: "2px" }}>
                      GEO Score
                    </span>
                  </div>
                </div>

                {/* 右侧核心指标明细 */}
                <div style={{ flex: 1, minWidth: "180px" }}>
                  <BlockStack gap="300">
                    <div>
                      <InlineStack align="space-between">
                        <Text as="span" variant="bodySm" fontWeight="medium">
                          JSON-LD Schema Coverage
                        </Text>
                        <Text as="span" variant="bodySm" fontWeight="bold">
                          {data.totalProducts > 0
                            ? Math.round((data.optimizedTotal / data.totalProducts) * 100)
                            : 0}
                          %
                        </Text>
                      </InlineStack>
                      <div style={{ height: 7, background: "#f1f5f9", borderRadius: 99, marginTop: 5, overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: `${data.totalProducts > 0 ? Math.round((data.optimizedTotal / data.totalProducts) * 100) : 0}%`,
                            background: "#10b981",
                            borderRadius: 99,
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <InlineStack align="space-between">
                        <Text as="span" variant="bodySm" fontWeight="medium">
                          llms.txt Directory Status
                        </Text>
                        <Text as="span" variant="bodySm" fontWeight="bold" tone={data.hasLlmsTxt ? "success" : "caution"}>
                          {data.hasLlmsTxt ? "Published" : "Not Published"}
                        </Text>
                      </InlineStack>
                      <div style={{ height: 7, background: "#f1f5f9", borderRadius: 99, marginTop: 5, overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: data.hasLlmsTxt ? "100%" : "15%",
                            background: data.hasLlmsTxt ? "#3b82f6" : "#f59e0b",
                            borderRadius: 99,
                          }}
                        />
                      </div>
                    </div>

                    <div>
                      <InlineStack align="space-between">
                        <Text as="span" variant="bodySm" fontWeight="medium">
                          Plan Quota ({data.plan})
                        </Text>
                        <Text as="span" variant="bodySm" fontWeight="bold">
                          {data.optimizedCount} / {data.planLimit > 10000 ? "∞" : data.planLimit}
                        </Text>
                      </InlineStack>
                      <div style={{ height: 7, background: "#f1f5f9", borderRadius: 99, marginTop: 5, overflow: "hidden" }}>
                        <div
                          style={{
                            height: "100%",
                            width: `${Math.min(100, Math.round((data.optimizedCount / Math.max(1, data.planLimit > 10000 ? 100 : data.planLimit)) * 100))}%`,
                            background: "#6366f1",
                            borderRadius: 99,
                          }}
                        />
                      </div>
                    </div>
                  </BlockStack>
                </div>
              </InlineStack>
            </BlockStack>
          </div>

          {/* 右卡：全店商品分数分布柱状图 */}
          {(() => {
            const highCount = data.products.filter((p) => p.geoScore >= 80).length;
            const midCount = data.products.filter((p) => p.geoScore >= 50 && p.geoScore < 80).length;
            const lowCount = data.products.filter((p) => p.geoScore < 50).length;
            const maxBar = Math.max(1, highCount, midCount, lowCount);
            const bars = [
              { label: "AI-Ready (80-100)", count: highCount, color: "#10b981", bg: "#ecfdf5" },
              { label: "Needs Work (50-79)", count: midCount, color: "#f59e0b", bg: "#fffbeb" },
              { label: "Critical (0-49)", count: lowCount, color: "#ef4444", bg: "#fef2f2" },
            ];
            return (
              <div className="rp-kpi-card" style={{ padding: "24px" }}>
                <BlockStack gap="400">
                  <InlineStack align="space-between" blockAlign="center">
                    <BlockStack gap="050">
                      <Text as="h2" variant="headingMd">
                        Product Score Distribution
                      </Text>
                      <Text as="p" variant="bodySm" tone="subdued">
                        Breakdown of catalog readiness for ChatGPT &amp; Perplexity
                      </Text>
                    </BlockStack>
                    <Link to="/app/billing">
                      <Text as="span" variant="bodySm" fontWeight="semibold">
                        Upgrade Plan →
                      </Text>
                    </Link>
                  </InlineStack>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(3, 1fr)",
                      gap: "16px",
                      alignItems: "end",
                      height: "130px",
                      paddingTop: "10px",
                    }}
                  >
                    {bars.map((bar) => {
                      const pct = Math.max(14, Math.round((bar.count / maxBar) * 100));
                      return (
                        <div
                          key={bar.label}
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            alignItems: "center",
                            height: "100%",
                            justifyContent: "flex-end",
                            gap: "6px",
                          }}
                        >
                          <span style={{ fontSize: "15px", fontWeight: 800, color: "#0f172a" }}>
                            {bar.count}
                          </span>
                          <div
                            style={{
                              width: "100%",
                              maxWidth: "56px",
                              height: `${pct}%`,
                              background: bar.color,
                              borderRadius: "8px 8px 4px 4px",
                              transition: "height 0.3s ease",
                            }}
                          />
                          <span
                            style={{
                              fontSize: "11px",
                              color: "#475569",
                              textAlign: "center",
                              fontWeight: 500,
                            }}
                          >
                            {bar.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </BlockStack>
              </div>
            );
          })()}
        </InlineGrid>

        {/* 快速上手引导条 */}
        <div className="rp-step-bar">
          <InlineGrid columns={{ xs: 1, md: 3 }} gap="400">
            <InlineStack gap="200" blockAlign="center">
              <Badge tone={data.optimizedTotal > 0 ? "success" : "info"}>
                Step 1
              </Badge>
              <Text as="p" variant="bodySm" fontWeight="medium">
                Optimize products with AI JSON-LD
              </Text>
            </InlineStack>
            <InlineStack gap="200" blockAlign="center">
              <Badge tone={data.hasLlmsTxt ? "success" : "info"}>Step 2</Badge>
              <Text as="p" variant="bodySm" fontWeight="medium">
                Publish your store{" "}
                <Link to="/app/llms">llms.txt directory</Link>
              </Text>
            </InlineStack>
            <InlineStack gap="200" blockAlign="center">
              <Badge tone="info">Step 3</Badge>
              <Text as="p" variant="bodySm" fontWeight="medium">
                Enable App Embed in Theme Editor
              </Text>
            </InlineStack>
          </InlineGrid>
        </div>

        {/* 商品专业表格 */}
        <Layout>
          <Layout.Section>
            <div className="rp-table-shell">
              <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab}>
                <Box padding="300">
                  <TextField
                    label="Search products"
                    labelHidden
                    value={searchQuery}
                    onChange={setSearchQuery}
                    placeholder="Filter products by title..."
                    autoComplete="off"
                    clearButton
                    onClearButtonClick={() => setSearchQuery("")}
                  />
                </Box>

                {filteredProducts.length === 0 ? (
                  <Box padding="600">
                    <EmptyState
                      heading="No matching products"
                      image="https://cdn.shopify.com/s/files/1/0262/4071/2726/files/emptystate-files.png"
                    >
                      <p>Try clearing your search filter or switching tabs.</p>
                    </EmptyState>
                  </Box>
                ) : (
                  <IndexTable
                    resourceName={{ singular: "product", plural: "products" }}
                    itemCount={filteredProducts.length}
                    selectable={false}
                    headings={[
                      { title: "Product" },
                      { title: "GEO Score" },
                      { title: "Status" },
                      { title: "Top Diagnosis" },
                      { title: "Actions", alignment: "end" },
                    ]}
                  >
                    {rowMarkup}
                  </IndexTable>
                )}
              </Tabs>
            </div>
          </Layout.Section>
        </Layout>
      </BlockStack>

      {/* AI 优化结果预览弹窗 */}
      <Modal
        open={Boolean(previewItem)}
        onClose={() => {
          setPreviewItem(null);
          setCopied(false);
        }}
        title={previewItem ? `AI GEO Preview: ${previewItem.title}` : ""}
        primaryAction={{
          content: copied ? "Copied!" : "Copy JSON-LD",
          onAction: handleCopySchema,
        }}
        secondaryActions={[
          {
            content: "Close",
            onAction: () => {
              setPreviewItem(null);
              setCopied(false);
            },
          },
        ]}
      >
        <Modal.Section>
          {previewItem && (
            <BlockStack gap="400">
              <BlockStack gap="100">
                <Text as="h3" variant="headingSm">
                  AI Shopping Summary
                </Text>
                <Box
                  padding="300"
                  background="bg-surface-secondary"
                  borderRadius="200"
                >
                  <Text as="p" variant="bodyMd">
                    {previewItem.aiSummary || "N/A"}
                  </Text>
                </Box>
              </BlockStack>

              <Divider />

              <BlockStack gap="200">
                <Text as="h3" variant="headingSm">
                  Generated FAQs ({previewItem.faqs.length})
                </Text>
                {previewItem.faqs.map((faq, idx) => (
                  <Box
                    key={idx}
                    padding="300"
                    background="bg-surface-secondary"
                    borderRadius="200"
                  >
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
                    background: "#1e1e1e",
                    color: "#d4d4d4",
                    padding: "14px",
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
