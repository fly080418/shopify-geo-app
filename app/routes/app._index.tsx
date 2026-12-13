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

        {/* 酷炫深邃极光科技感 Hero Banner */}
        <div
          style={{
            position: "relative",
            overflow: "hidden",
            borderRadius: "16px",
            padding: "28px 32px",
            color: "#ffffff",
            background:
              "radial-gradient(circle at 85% 20%, rgba(16, 185, 129, 0.38) 0%, transparent 45%), radial-gradient(circle at 15% 80%, rgba(59, 130, 246, 0.35) 0%, transparent 50%), linear-gradient(135deg, #0b1120 0%, #111c3a 55%, #0d2b2a 100%)",
            boxShadow: "0 12px 32px rgba(15, 23, 42, 0.22)",
            border: "1px solid rgba(255, 255, 255, 0.1)",
          }}
        >
          <div
            style={{
              position: "absolute",
              inset: 0,
              backgroundImage:
                "linear-gradient(rgba(255,255,255,0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.04) 1px, transparent 1px)",
              backgroundSize: "28px 28px",
              pointerEvents: "none",
            }}
          />
          <div
            style={{
              position: "relative",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "24px",
            }}
          >
            <div style={{ maxWidth: "560px" }}>
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "4px 12px",
                  borderRadius: "999px",
                  background: "rgba(16, 185, 129, 0.18)",
                  border: "1px solid rgba(52, 211, 153, 0.4)",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#6ee7b7",
                  marginBottom: "12px",
                }}
              >
                <span>✦ AI Search Visibility Engine</span>
              </div>
              <div
                style={{
                  fontSize: "26px",
                  fontWeight: 800,
                  lineHeight: 1.2,
                  letterSpacing: "-0.025em",
                  marginBottom: "10px",
                }}
              >
                Turn Your Store Into an AI-Recommended Brand
              </div>
              <div
                style={{
                  fontSize: "13px",
                  color: "rgba(226, 232, 240, 0.82)",
                  lineHeight: 1.55,
                  marginBottom: "16px",
                }}
              >
                Auto-generate factual product summaries, FAQs, Schema.org
                JSON-LD, and hosted llms.txt so AI shopping assistants cite and
                recommend your products first.
              </div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                <span className="rp-engine-pill">
                  <span className="rp-engine-dot" /> ChatGPT Search
                </span>
                <span className="rp-engine-pill">
                  <span className="rp-engine-dot" /> Perplexity
                </span>
                <span className="rp-engine-pill">
                  <span className="rp-engine-dot" /> Claude
                </span>
                <span className="rp-engine-pill">
                  <span className="rp-engine-dot" /> Google AI Overview
                </span>
              </div>
            </div>

            {/* SVG 发光环形 GEO Score 仪表盘 */}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "18px",
                background: "rgba(255, 255, 255, 0.07)",
                backdropFilter: "blur(12px)",
                border: "1px solid rgba(255, 255, 255, 0.14)",
                borderRadius: "16px",
                padding: "16px 22px",
              }}
            >
              <div style={{ position: "relative", width: 84, height: 84 }}>
                <svg width="84" height="84" viewBox="0 0 84 84">
                  <circle
                    cx="42"
                    cy="42"
                    r="35"
                    fill="none"
                    stroke="rgba(255,255,255,0.12)"
                    strokeWidth="7"
                  />
                  <circle
                    cx="42"
                    cy="42"
                    r="35"
                    fill="none"
                    stroke={data.avgScore >= 75 ? "#34d399" : "#fbbf24"}
                    strokeWidth="7"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.round((data.avgScore / 100) * 220)} 220`}
                    transform="rotate(-90 42 42)"
                    style={{
                      filter:
                        data.avgScore >= 75
                          ? "drop-shadow(0 0 6px rgba(52,211,153,0.7))"
                          : "drop-shadow(0 0 6px rgba(251,191,36,0.7))",
                    }}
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
                  <span style={{ fontSize: "22px", fontWeight: 800, lineHeight: 1 }}>
                    {data.avgScore}
                  </span>
                  <span style={{ fontSize: "10px", color: "rgba(203,213,225,0.75)" }}>
                    GEO
                  </span>
                </div>
              </div>
              <div style={{ fontSize: "12px", color: "#e2e8f0", lineHeight: 1.8 }}>
                <div style={{ fontSize: "11px", color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Catalog Readiness
                </div>
                <div>
                  ✓ <strong>{data.optimizedTotal}</strong> / {data.totalProducts} AI-Ready
                </div>
                <div>
                  ✦ Plan: <strong>{data.plan}</strong> ({data.optimizedCount}/
                  {data.planLimit > 10000 ? "∞" : data.planLimit})
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3 KPI 高级卡片 */}
        <InlineGrid columns={{ xs: 1, sm: 3 }} gap="400">
          <div className="rp-kpi-card">
            <BlockStack gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="200" blockAlign="center">
                  <span
                    className="rp-kpi-icon"
                    style={{ background: "#ecfdf5", color: "#059669" }}
                  >
                    ✦
                  </span>
                  <Text as="h2" variant="headingSm" tone="subdued">
                    Store GEO Score
                  </Text>
                </InlineStack>
                <Badge tone={scoreTone}>{scoreLabel}</Badge>
              </InlineStack>
              <Text as="p" variant="heading2xl">
                {data.avgScore}
                <Text as="span" variant="bodyMd" tone="subdued">
                  {" "}
                  / 100
                </Text>
              </Text>
              <ProgressBar
                progress={data.avgScore}
                size="small"
                tone={data.avgScore >= 75 ? "success" : "highlight"}
              />
            </BlockStack>
          </div>

          <div className="rp-kpi-card">
            <BlockStack gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="200" blockAlign="center">
                  <span
                    className="rp-kpi-icon"
                    style={{ background: "#eff6ff", color: "#2563eb" }}
                  >
                    {"{}"}
                  </span>
                  <Text as="h2" variant="headingSm" tone="subdued">
                    AI-Ready Products
                  </Text>
                </InlineStack>
                <Badge tone="info">JSON-LD</Badge>
              </InlineStack>
              <Text as="p" variant="heading2xl">
                {data.optimizedTotal}
                <Text as="span" variant="bodyMd" tone="subdued">
                  {" "}
                  / {data.totalProducts}
                </Text>
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Product + FAQPage schema active
              </Text>
            </BlockStack>
          </div>

          <div className="rp-kpi-card">
            <BlockStack gap="200">
              <InlineStack align="space-between" blockAlign="center">
                <InlineStack gap="200" blockAlign="center">
                  <span
                    className="rp-kpi-icon"
                    style={{ background: "#f5f3ff", color: "#7c3aed" }}
                  >
                    ⚡
                  </span>
                  <Text as="h2" variant="headingSm" tone="subdued">
                    Plan Quota ({data.plan})
                  </Text>
                </InlineStack>
                <Link to="/app/billing">
                  <Text as="span" variant="bodySm" fontWeight="semibold">
                    Upgrade →
                  </Text>
                </Link>
              </InlineStack>
              <Text as="p" variant="heading2xl">
                {data.optimizedCount}
                <Text as="span" variant="bodyMd" tone="subdued">
                  {" "}
                  / {data.planLimit > 10000 ? "∞" : data.planLimit}
                </Text>
              </Text>
              <Text as="p" variant="bodySm" tone="subdued">
                Monthly AI optimizations used
              </Text>
            </BlockStack>
          </div>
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
