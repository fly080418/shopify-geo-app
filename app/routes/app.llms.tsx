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
  Text,
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { buildLlmsTxt } from "../services/geo-analyzer.server";
import { fetchShopifyCollections } from "../services/shopify-sync.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;

  const settings = await prisma.shopSettings.upsert({
    where: { shop },
    update: {},
    create: { shop },
  });

  const products = await prisma.productGeoRecord.findMany({
    where: { shop },
    orderBy: { geoScore: "desc" },
    take: 100,
  });

  const preview =
    settings.llmsTxtContent ||
    buildLlmsTxt({
      shopDomain: shop,
      brandSummary: settings.brandSummary,
      shippingPolicyText: settings.shippingPolicyText,
      returnPolicyText: settings.returnPolicyText,
      products: products.map((p) => ({
        title: p.title,
        handle: p.handle,
        aiSummary: p.aiSummary,
      })),
    });

  return json({
    shop,
    proxyUrl: `https://${shop}/apps/geo`,
    brandSummary: settings.brandSummary,
    shippingPolicyText: settings.shippingPolicyText,
    returnPolicyText: settings.returnPolicyText,
    preview,
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();

  const brandSummary = String(formData.get("brandSummary") || "");
  const shippingPolicyText = String(formData.get("shippingPolicyText") || "");
  const returnPolicyText = String(formData.get("returnPolicyText") || "");

  const [products, collections] = await Promise.all([
    prisma.productGeoRecord.findMany({
      where: { shop },
      orderBy: { geoScore: "desc" },
      take: 100,
    }),
    fetchShopifyCollections(admin, 25),
  ]);

  const llmsTxtContent = buildLlmsTxt({
    shopDomain: shop,
    brandSummary,
    shippingPolicyText,
    returnPolicyText,
    collections,
    products: products.map((p) => ({
      title: p.title,
      handle: p.handle,
      aiSummary: p.aiSummary,
    })),
  });

  await prisma.shopSettings.upsert({
    where: { shop },
    update: {
      brandSummary,
      shippingPolicyText,
      returnPolicyText,
      llmsTxtContent,
    },
    create: {
      shop,
      brandSummary,
      shippingPolicyText,
      returnPolicyText,
      llmsTxtContent,
    },
  });

  return json({ saved: true, preview: llmsTxtContent });
};

export default function LlmsTxtPage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();

  const [brandSummary, setBrandSummary] = useState(data.brandSummary);
  const [shippingPolicyText, setShippingPolicyText] = useState(
    data.shippingPolicyText
  );
  const [returnPolicyText, setReturnPolicyText] = useState(
    data.returnPolicyText
  );
  const [copied, setCopied] = useState(false);

  const previewText = actionData?.preview || data.preview;

  const handleSave = () => {
    const fd = new FormData();
    fd.append("brandSummary", brandSummary);
    fd.append("shippingPolicyText", shippingPolicyText);
    fd.append("returnPolicyText", returnPolicyText);
    submit(fd, { method: "post" });
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(previewText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Page
      title="llms.txt Directory"
      titleMetadata={<Badge tone="success">Live Endpoint</Badge>}
      subtitle="Publish a clean, AI-readable store directory for ChatGPT, Claude & Perplexity bots"
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        {actionData?.saved && (
          <Banner tone="success" title="llms.txt published">
            <p>Your live llms.txt endpoint has been updated and synced.</p>
          </Banner>
        )}

        {/* 顶部深色端点状态条 */}
        <div className="rp-hero" style={{ padding: "20px 26px" }}>
          <div className="rp-hero-grid" />
          <div
            style={{
              position: "relative",
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "12px",
            }}
          >
            <div>
              <div style={{ fontSize: "12px", color: "#6ee7b7", fontWeight: 600 }}>
                ● ACTIVE AI CRAWLER ENDPOINT
              </div>
              <div style={{ fontSize: "16px", fontWeight: 700, marginTop: "4px" }}>
                {data.proxyUrl}
              </div>
            </div>
            <Button onClick={handleCopy}>
              {copied ? "Copied llms.txt!" : "Copy llms.txt"}
            </Button>
          </div>
        </div>

        <InlineGrid columns={{ xs: 1, md: 2 }} gap="500">
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                Store Brand &amp; Policy Context
              </Text>
              <TextField
                label="Brand Summary (1-2 sentences)"
                value={brandSummary}
                onChange={setBrandSummary}
                multiline={3}
                autoComplete="off"
                placeholder="e.g., Eco-friendly outdoor gear engineered in Colorado with a lifetime warranty."
              />
              <TextField
                label="Shipping Policy Summary"
                value={shippingPolicyText}
                onChange={setShippingPolicyText}
                autoComplete="off"
                placeholder="e.g., Free US shipping over $50. Ships within 24 hours."
              />
              <TextField
                label="Return Policy Summary"
                value={returnPolicyText}
                onChange={setReturnPolicyText}
                autoComplete="off"
                placeholder="e.g., 30-day hassle-free returns and instant store credit."
              />
              <InlineStack align="end">
                <Button
                  variant="primary"
                  loading={navigation.state === "submitting"}
                  onClick={handleSave}
                >
                  Save &amp; Publish llms.txt
                </Button>
              </InlineStack>
            </BlockStack>
          </Card>

          <div className="rp-terminal">
            <div className="rp-terminal-header">
              <div className="rp-terminal-dots">
                <span className="rp-dot" style={{ background: "#ff5f56" }} />
                <span className="rp-dot" style={{ background: "#ffbd2e" }} />
                <span className="rp-dot" style={{ background: "#27c93f" }} />
              </div>
              <span style={{ color: "#8b949e", fontSize: "12px", fontFamily: "monospace" }}>
                /apps/geo — llms.txt
              </span>
              <span style={{ color: "#3fb950", fontSize: "11px", fontWeight: 600 }}>
                200 OK
              </span>
            </div>
            <pre className="rp-terminal-body">{previewText}</pre>
          </div>
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}
