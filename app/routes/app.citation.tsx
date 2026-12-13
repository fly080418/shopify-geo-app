import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useSubmit,
} from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  Card,
  InlineGrid,
  InlineStack,
  Page,
  ProgressBar,
  Text,
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  generateGeoOptimization,
  simulateAiCitation,
  type CitationEngine,
  type CitationSimulationResult,
} from "../services/llm-optimizer.server";
import {
  auditProductGeo,
  buildProductJsonLd,
} from "../services/geo-analyzer.server";
import {
  fetchShopifyProducts,
  saveGeoSchemaMetafield,
} from "../services/shopify-sync.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const url = new URL(request.url);
  const initialQuery =
    url.searchParams.get("q") || "best affordable snowboard for beginners";
  const count = await prisma.productGeoRecord.count({ where: { shop } });
  const optimizedCount = await prisma.productGeoRecord.count({
    where: { shop, isOptimized: true },
  });
  return json({
    shop,
    count,
    optimizedCount,
    initialQuery,
    hasOpenAi: Boolean(process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY),
    hasPerplexity: Boolean(process.env.PERPLEXITY_API_KEY || process.env.OPENROUTER_API_KEY),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const intent = String(formData.get("intent") || "simulate");
  const query = String(formData.get("query") || "").trim();
  const engine = (String(formData.get("engine") || "chatgpt") === "perplexity"
    ? "perplexity"
    : "chatgpt") as CitationEngine;

  if (intent === "apply_fix") {
    const productTitle = String(formData.get("productTitle") || "").trim();
    const missingSignals = String(formData.get("missingSignals") || "");

    const settings = await prisma.shopSettings.upsert({
      where: { shop },
      update: {},
      create: { shop },
    });

    const allProducts = await fetchShopifyProducts(admin, 50);
    const target =
      allProducts.find(
        (p) => p.title.toLowerCase() === productTitle.toLowerCase()
      ) || allProducts[0];

    if (!target) {
      return json({ error: "No product found in store to optimize." }, { status: 404 });
    }

    const llmOutput = await generateGeoOptimization(target, {
      targetLanguage: settings.targetLanguage,
      brandVoice: settings.brandVoice,
      focusContext: `Target Buyer Query: "${query}"\nMissing Signals to Address: ${missingSignals}`,
    });

    const schemaJsonLd = buildProductJsonLd({
      shopDomain: shop,
      product: target,
      aiSummary: llmOutput.aiSummary,
      faqs: llmOutput.faqs,
    });

    await saveGeoSchemaMetafield(admin, target.id, schemaJsonLd, llmOutput.faqs);
    const audit = auditProductGeo({ ...target, hasGeoMetafield: true });

    await prisma.productGeoRecord.upsert({
      where: { shop_productId: { shop, productId: target.id } },
      update: {
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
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
        geoScore: audit.score,
        issuesJson: JSON.stringify(audit.issues),
        aiSummary: llmOutput.aiSummary,
        faqJson: JSON.stringify(llmOutput.faqs),
        schemaJsonLd,
        isOptimized: true,
        lastOptimizedAt: new Date(),
      },
    });

    // 修复后自动重跑一次模拟，让老板立刻看到分数变化
    const products = await prisma.productGeoRecord.findMany({
      where: { shop },
      orderBy: { geoScore: "desc" },
      take: 25,
    });

    const updatedSim = await simulateAiCitation({
      query: query || `best ${target.title}`,
      shopDomain: shop,
      engine,
      products: products.map((p) => ({
        title: p.title,
        geoScore: p.geoScore,
        isOptimized: p.isOptimized,
        aiSummary: p.aiSummary,
        faqs: JSON.parse(p.faqJson || "[]") as Array<{
          question: string;
          answer: string;
        }>,
      })),
    });

    return json({
      query,
      result: updatedSim,
      fixMessage: `Applied targeted AI GEO fix to "${target.title}" and re-verified citation readiness!`,
    });
  }

  if (!query) {
    return json({ error: "Please enter a buyer search query." }, { status: 400 });
  }

  const products = await prisma.productGeoRecord.findMany({
    where: { shop },
    orderBy: { geoScore: "desc" },
    take: 25,
  });

  const result = await simulateAiCitation({
    query,
    shopDomain: shop,
    engine,
    products: products.map((p) => ({
      title: p.title,
      geoScore: p.geoScore,
      isOptimized: p.isOptimized,
      aiSummary: p.aiSummary,
    })),
  });

  return json({ query, result });
};

export default function CitationLabPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();

  const [query, setQuery] = useState(data.initialQuery);
  const [engine, setEngine] = useState<CitationEngine>("chatgpt");
  const isSubmitting = navigation.state !== "idle";
  const activeIntent = navigation.formData?.get("intent");

  const handleRun = () => {
    const fd = new FormData();
    fd.append("intent", "simulate");
    fd.append("query", query);
    fd.append("engine", engine);
    submit(fd, { method: "post" });
  };

  const sim: CitationSimulationResult | null =
    actionData && "result" in actionData ? actionData.result : null;

  const handleApplyFix = () => {
    if (!sim) return;
    const fd = new FormData();
    fd.append("intent", "apply_fix");
    fd.append("query", query);
    fd.append("engine", engine);
    fd.append("productTitle", sim.recommendedProduct);
    fd.append("missingSignals", sim.missingSignals.join("; "));
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title="AI Citation Lab"
      titleMetadata={<Badge tone="info">Pro Feature</Badge>}
      subtitle="Test how ChatGPT Shopping & Perplexity evaluate your store and apply 1-click AI fixes"
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        {actionData &&
          "fixMessage" in actionData &&
          typeof actionData.fixMessage === "string" && (
            <Banner tone="success" title="AI Fix Applied">
              <p>{actionData.fixMessage}</p>
            </Banner>
          )}

        <div className="rp-panel">
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              Simulate a Buyer Prompt in ChatGPT / Perplexity
            </Text>
            <Text as="p" variant="bodySm" tone="subdued">
              Catalog indexed: <strong>{data.optimizedCount}</strong> AI-ready /{" "}
              {data.count} total products
            </Text>
            <InlineStack gap="200" blockAlign="center">
              <button
                type="button"
                className={engine === "chatgpt" ? "rp-btn-primary rp-btn-sm" : "rp-btn-secondary rp-btn-sm"}
                onClick={() => setEngine("chatgpt")}
              >
                ChatGPT (OpenAI){data.hasOpenAi ? " · Live" : " · Fallback"}
              </button>
              <button
                type="button"
                className={engine === "perplexity" ? "rp-btn-primary rp-btn-sm" : "rp-btn-secondary rp-btn-sm"}
                onClick={() => setEngine("perplexity")}
              >
                Perplexity (Web Sonar){data.hasPerplexity ? " · Live" : " · Fallback"}
              </button>
            </InlineStack>
            <InlineStack gap="300" blockAlign="end">
              <div style={{ flex: 1 }}>
                <TextField
                  label="Buyer search prompt"
                  labelHidden
                  value={query}
                  onChange={setQuery}
                  autoComplete="off"
                  placeholder="e.g., best waterproof winter jacket under $150"
                />
              </div>
              <Button
                variant="primary"
                loading={isSubmitting && activeIntent === "simulate"}
                disabled={isSubmitting}
                onClick={handleRun}
              >
                Run AI Citation Test
              </Button>
            </InlineStack>
          </BlockStack>
        </div>

        {sim && (
          <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
            <Card>
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h3" variant="headingMd">
                    Citation Match Score
                  </Text>
                  <Badge tone={sim.wouldRecommend ? "success" : "attention"}>
                    {sim.wouldRecommend ? "Likely Cited" : "Needs Stronger Signals"}
                  </Badge>
                </InlineStack>
                <Text as="p" variant="heading2xl">
                  {sim.matchScore} / 100
                </Text>
                {sim.engineLabel && (
                  <Text as="p" variant="bodySm" tone="subdued">
                    Engine: <strong>{sim.engineLabel}</strong>
                  </Text>
                )}
                <ProgressBar
                  progress={sim.matchScore}
                  tone={sim.matchScore >= 70 ? "success" : "highlight"}
                />
                <Text as="p" variant="bodySm">
                  <strong>Top Matched Product:</strong> {sim.recommendedProduct}
                </Text>
                <div
                  style={{
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                    padding: 14,
                    fontSize: 13,
                    lineHeight: 1.6,
                  }}
                >
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#64748b",
                      marginBottom: 4,
                    }}
                  >
                    SIMULATED AI ANSWER PREVIEW
                  </div>
                  {sim.aiAnswerPreview}
                </div>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="400">
                <BlockStack gap="200">
                  <Text as="h3" variant="headingMd">
                    Missing AI Signals
                  </Text>
                  {sim.missingSignals.map((item, i) => (
                    <Text key={i} as="p" variant="bodySm" tone="critical">
                      • {item}
                    </Text>
                  ))}
                </BlockStack>

                <BlockStack gap="200">
                  <Text as="h3" variant="headingMd">
                    Recommended Actions
                  </Text>
                  {sim.actionTips.map((tip, i) => (
                    <Text key={i} as="p" variant="bodySm" tone="success">
                      ✓ {tip}
                    </Text>
                  ))}
                </BlockStack>

                <Button
                  variant="primary"
                  fullWidth
                  loading={isSubmitting && activeIntent === "apply_fix"}
                  disabled={isSubmitting}
                  onClick={handleApplyFix}
                >
                  ✦ Auto-Fix &amp; Re-Test
                </Button>
              </BlockStack>
            </Card>
          </InlineGrid>
        )}

        {sim?.categoryBenchmark && (
          <div className="rp-panel">
            <BlockStack gap="300">
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h3" variant="headingMd">
                  🏆 Top-Ranking Category Benchmark (How Best-Sellers Write JSON-LD)
                </Text>
                <Badge tone="success">Reference Example</Badge>
              </InlineStack>
              <div
                style={{
                  background: "#f8fafc",
                  border: "1px solid #e2e8f0",
                  borderRadius: 12,
                  padding: 16,
                }}
              >
                <BlockStack gap="200">
                  <Text as="p" variant="bodySm">
                    <strong>Benchmark Title Structure:</strong>{" "}
                    {sim.categoryBenchmark.benchmarkTitle}
                  </Text>
                  <Text as="p" variant="bodySm">
                    <strong>Benchmark JSON-LD Summary:</strong>{" "}
                    {sim.categoryBenchmark.benchmarkSummary}
                  </Text>
                  <BlockStack gap="100">
                    <Text as="p" variant="bodySm" fontWeight="semibold">
                      Key JSON-LD Practices Used by Top Sellers:
                    </Text>
                    {sim.categoryBenchmark.jsonLdHighlights.map((h, idx) => (
                      <Text key={idx} as="p" variant="bodySm" tone="subdued">
                        ✦ {h}
                      </Text>
                    ))}
                  </BlockStack>
                </BlockStack>
              </div>
            </BlockStack>
          </div>
        )}
      </BlockStack>
    </Page>
  );
}
