import { useEffect, useState } from "react";
import { SettingsBar } from "../components/SettingsBar";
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
    orderBy: [{ isOptimized: "desc" }, { updatedAt: "desc" }],
    take: 100,
  });

  const preview =
    settings.llmsTxtContent ||
    buildLlmsTxt({
      shopDomain: settings?.primaryDomain || shop,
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

  const [products, collections, settings] = await Promise.all([
    prisma.productGeoRecord.findMany({
      where: { shop },
      orderBy: [{ isOptimized: "desc" }, { updatedAt: "desc" }],
      take: 100,
    }),
    fetchShopifyCollections(admin, 25),
    prisma.shopSettings.findUnique({ where: { shop } }),
  ]);

  const llmsTxtContent = buildLlmsTxt({
    shopDomain: settings?.primaryDomain || shop,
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
      collectionsJson: JSON.stringify(collections),
    },
    create: {
      shop,
      brandSummary,
      shippingPolicyText,
      returnPolicyText,
      llmsTxtContent,
      collectionsJson: JSON.stringify(collections),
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
  const [isZh, setIsZh] = useState(false);

  useEffect(() => {
    setIsZh(window.localStorage.getItem("rp_ui_locale") === "zh");
  }, []);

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
      title={isZh ? "llms.txt AI 知识库目录" : "llms.txt Directory"}
      titleMetadata={<Badge tone="success">{isZh ? "实时端点已生效" : "Live Endpoint"}</Badge>}
      subtitle={
        isZh
          ? "为 ChatGPT、Claude 与 Perplexity 爬虫自动发布干净易读的店铺知识库目录"
          : "Publish a clean, AI-readable store directory for ChatGPT, Claude & Perplexity bots"
      }
      backAction={{ content: isZh ? "返回仪表盘" : "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        <Banner tone="info">
          <p>
            {isZh
              ? "注意：自 2026 年 5 月起，Shopify 已为每个店铺原生提供 /agents.md，/llms.txt 默认镜像它。本页发布的是自定义端点（/apps/geo），用于补充品牌与政策信息；主发现文件请以 Shopify 原生的 /agents.md 为准。"
              : "Note: since May 2026 Shopify serves /agents.md natively on every store and /llms.txt mirrors it. This page publishes a custom endpoint (/apps/geo) that supplements extra brand & policy content; the canonical discovery file remains Shopify's /agents.md."}
          </p>
        </Banner>
        {actionData?.saved && (
          <Banner tone="success" title={isZh ? "llms.txt 已发布更新" : "llms.txt published"}>
            <p>
              {isZh
                ? "你的实时 llms.txt 端点已同步更新，AI 爬虫现在可以抓取最新品牌与政策信息。"
                : "Your live llms.txt endpoint has been updated and synced."}
            </p>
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
                {isZh ? "● 生效中的 AI 爬虫抓取地址" : "● ACTIVE AI CRAWLER ENDPOINT"}
              </div>
              <div style={{ fontSize: "16px", fontWeight: 700, marginTop: "4px" }}>
                {data.proxyUrl}
              </div>
            </div>
            <Button onClick={handleCopy}>
              {copied
                ? isZh
                  ? "已复制 llms.txt！"
                  : "Copied llms.txt!"
                : isZh
                  ? "复制 llms.txt 内容"
                  : "Copy llms.txt"}
            </Button>
          </div>
        </div>

        <InlineGrid columns={{ xs: 1, md: 2 }} gap="500">
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                {isZh ? "店铺品牌与售后政策配置" : "Store Brand & Policy Context"}
              </Text>
              <TextField
                label={isZh ? "品牌简介（1~2 句话）" : "Brand Summary (1-2 sentences)"}
                value={brandSummary}
                onChange={setBrandSummary}
                multiline={3}
                autoComplete="off"
                placeholder={
                  isZh
                    ? "例如：专注环保户外雪板装备的品牌，提供终身质保与全球直邮。"
                    : "e.g., Eco-friendly outdoor gear engineered in Colorado with a lifetime warranty."
                }
              />
              <TextField
                label={isZh ? "物流与运费政策" : "Shipping Policy Summary"}
                value={shippingPolicyText}
                onChange={setShippingPolicyText}
                autoComplete="off"
                placeholder={
                  isZh
                    ? "例如：满 $50 美国包邮，24 小时内极速发货。"
                    : "e.g., Free US shipping over $50. Ships within 24 hours."
                }
              />
              <TextField
                label={isZh ? "退换货政策" : "Return Policy Summary"}
                value={returnPolicyText}
                onChange={setReturnPolicyText}
                autoComplete="off"
                placeholder={
                  isZh
                    ? "例如：支持 30 天无理由退换货与极速退款。"
                    : "e.g., 30-day hassle-free returns and instant store credit."
                }
              />
              <SettingsBar id="rp-llms" zh={isZh} busy={navigation.state !== "idle"} save={handleSave}
                dirty={brandSummary !== data.brandSummary || shippingPolicyText !== data.shippingPolicyText || returnPolicyText !== data.returnPolicyText}
                discard={() => { setBrandSummary(data.brandSummary); setShippingPolicyText(data.shippingPolicyText); setReturnPolicyText(data.returnPolicyText); }} />
              <Text as="p" tone="subdued">{isZh ? "保存更改会同时发布 llms.txt。" : "Saving changes also publishes llms.txt."}</Text>
              <Button disabled={navigation.state !== "idle" || brandSummary !== data.brandSummary ||
                shippingPolicyText !== data.shippingPolicyText || returnPolicyText !== data.returnPolicyText}
                onClick={handleSave}>{isZh ? "用已保存设置重新生成并发布" : "Publish from saved settings"}</Button>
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
