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
  simulateAiCitation,
  type CitationSimulationResult,
} from "../services/llm-optimizer.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const count = await prisma.productGeoRecord.count({ where: { shop } });
  const optimizedCount = await prisma.productGeoRecord.count({
    where: { shop, isOptimized: true },
  });
  return json({ shop, count, optimizedCount });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();
  const query = String(formData.get("query") || "").trim();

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

  const [query, setQuery] = useState(
    "best affordable snowboard for beginners"
  );
  const isSubmitting = navigation.state === "submitting";

  const handleRun = () => {
    const fd = new FormData();
    fd.append("query", query);
    submit(fd, { method: "post" });
  };

  const sim: CitationSimulationResult | null =
    actionData && "result" in actionData ? actionData.result : null;

  return (
    <Page
      title="AI Citation Lab"
      titleMetadata={<Badge tone="info">Pro Feature</Badge>}
      subtitle="Test how ChatGPT Shopping & Perplexity evaluate your store for real buyer questions"
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        <div className="rp-panel">
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              Simulate a Buyer Prompt in ChatGPT / Perplexity
            </Text>
            <Text as="p" variant="bodySm" tone="subdued">
              Catalog indexed: <strong>{data.optimizedCount}</strong> AI-ready /{" "}
              {data.count} total products
            </Text>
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
                loading={isSubmitting}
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
                  <div style={{ fontSize: 11, fontWeight: 700, color: "#64748b", marginBottom: 4 }}>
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
              </BlockStack>
            </Card>
          </InlineGrid>
        )}
      </BlockStack>
    </Page>
  );
}
