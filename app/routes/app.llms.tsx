import { useState } from "react";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "@remix-run/react";
import {
  Banner,
  BlockStack,
  Button,
  Card,
  Layout,
  Page,
  Text,
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { buildLlmsTxt } from "../services/geo-analyzer.server";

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
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const formData = await request.formData();

  const brandSummary = String(formData.get("brandSummary") || "");
  const shippingPolicyText = String(formData.get("shippingPolicyText") || "");
  const returnPolicyText = String(formData.get("returnPolicyText") || "");

  const products = await prisma.productGeoRecord.findMany({
    where: { shop },
    orderBy: { geoScore: "desc" },
    take: 100,
  });

  const llmsTxtContent = buildLlmsTxt({
    shopDomain: shop,
    brandSummary,
    shippingPolicyText,
    returnPolicyText,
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

  const previewText = actionData?.preview || data.preview;

  const handleSave = () => {
    const fd = new FormData();
    fd.append("brandSummary", brandSummary);
    fd.append("shippingPolicyText", shippingPolicyText);
    fd.append("returnPolicyText", returnPolicyText);
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title="llms.txt Generator & Hosting"
      subtitle="Serve a clean AI-readable directory for ChatGPT, Claude & Perplexity bots"
    >
      <BlockStack gap="500">
        {actionData?.saved && (
          <Banner tone="success" title="llms.txt published">
            <p>Your live llms.txt endpoint has been updated.</p>
          </Banner>
        )}

        <Banner tone="info" title="Live Store Endpoint">
          <p>
            Once installed, your store automatically serves llms.txt at:{" "}
            <strong>{data.proxyUrl}</strong>
          </p>
        </Banner>

        <Layout>
          <Layout.Section>
            <Card>
              <BlockStack gap="400">
                <TextField
                  label="Brand Summary (1-2 sentences)"
                  value={brandSummary}
                  onChange={setBrandSummary}
                  multiline={2}
                  autoComplete="off"
                  placeholder="e.g., Eco-friendly outdoor gear engineered in Colorado with lifetime warranty."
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
                <Button
                  variant="primary"
                  loading={navigation.state === "submitting"}
                  onClick={handleSave}
                >
                  Save &amp; Regenerate llms.txt
                </Button>
              </BlockStack>
            </Card>
          </Layout.Section>

          <Layout.Section>
            <Card>
              <BlockStack gap="200">
                <Text as="h2" variant="headingMd">
                  Live Preview (llms.txt)
                </Text>
                <pre
                  style={{
                    background: "#f6f6f7",
                    padding: "12px",
                    borderRadius: "8px",
                    overflowX: "auto",
                    fontSize: "12px",
                    whiteSpace: "pre-wrap",
                  }}
                >
                  {previewText}
                </pre>
              </BlockStack>
            </Card>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
