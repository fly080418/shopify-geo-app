import { useEffect, useState } from "react";
import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Card,
  InlineGrid,
  InlineStack,
  Page,
  Text,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { fetchPolicyTexts } from "../services/check.server";
import {
  auditKnowledgeBaseFacts,
  fetchKnowledgeBaseFacts,
} from "../services/knowledge-base.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

  const settings = await prisma.shopSettings.findUnique({
    where: { shop },
    select: { primaryDomain: true },
  });
  const domain = settings?.primaryDomain || shop;

  const kb = await fetchKnowledgeBaseFacts(admin);
  let policyTexts = { refund: "", shipping: "" };
  if (kb.ok) {
    try {
      policyTexts = await fetchPolicyTexts(domain);
    } catch {
      // Password-protected or unreachable storefront: skip policy mismatch checks.
    }
  }

  const audit = auditKnowledgeBaseFacts(kb.facts, policyTexts, {
    fetchError: kb.error,
    legacyQaCount: kb.legacyQaCount,
  });

  return json({ shop, domain, audit });
};

function Kpi({ label, value }: { label: string; value: string | number }) {
  return (
    <Card>
      <BlockStack gap="100">
        <Text as="p" tone="subdued" variant="bodySm">
          {label}
        </Text>
        <Text as="p" variant="headingLg">
          {String(value)}
        </Text>
      </BlockStack>
    </Card>
  );
}

export default function KnowledgeBasePage() {
  const { domain, audit } = useLoaderData<typeof loader>();
  const [isZh, setIsZh] = useState(false);

  useEffect(() => {
    setIsZh(window.localStorage.getItem("rp_ui_locale") === "zh");
  }, []);

  return (
    <Page
      title={isZh ? "Knowledge Base 事实核对" : "Knowledge Base Audit"}
      subtitle={
        isZh
          ? "核对知识库事实的发布状态、政策差异和过期内容"
          : "Review published facts, policy differences and outdated information."
      }
      backAction={{ content: isZh ? "返回仪表盘" : "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        <Banner tone="info" title="Sales channels → Agentic → Knowledge base">
          <BlockStack gap="200">
            <p>{isZh
              ? "AI 智能体可通过 Ask MCP 查询已发布的事实。旧版 Storefront MCP 的政策与 FAQ 工具仍使用旧知识库。"
              : "AI agents can query published facts through Ask MCP. The legacy Storefront MCP policy and FAQ tool still uses the older knowledge base."}</p>
            <p>{isZh
              ? "修改政策页后，请核对已发布的事实。Shopify 扫描后可能提出更新建议，但不会自动改写事实。请审核建议，或手动编辑并确认发布状态。"
              : "After editing a policy page, check the published facts. Shopify may suggest changes after a scan, but it won’t apply them automatically. Review suggestions or edit the facts and confirm publication."}</p>
            <a href="https://help.shopify.com/en/manual/online-sales-channels/agentic-storefronts/knowledge-base" target="_blank" rel="noopener noreferrer">
              {isZh ? "查看 Shopify 官方说明 ↗" : "Read Shopify’s guide ↗"}
            </a>
          </BlockStack>
        </Banner>
        <details>
          <summary>{isZh ? "旧版应用迁移说明（2027 年 1 月 15 日停用）" : "Legacy app migration (retirement on January 15, 2027)"}</summary>
          <p>{isZh
            ? "请以旧应用中的事实总数为准。若不超过 1,000 条，Shopify 会自动迁移并发布自定义事实和被商家改写的店铺事实，请抽样核对。超过 1,000 条时，需在停用前手动添加这两类事实。"
            : "Check the total in the old app. With 1,000 facts or fewer, Shopify transfers and publishes additional facts and store fact overrides automatically. Spot-check the results. Above 1,000, add both types manually before retirement."}</p>
        </details>

        {!audit.ok && audit.error && (
          <Banner tone="critical" title={isZh ? "无法读取 Knowledge Base" : "Could not read Knowledge Base"}>
            <p>{audit.error}</p>
          </Banner>
        )}

        <InlineGrid columns={{ xs: 1, sm: 4 }} gap="400">
          <Kpi label={isZh ? "事实总数" : "Total facts"} value={audit.total} />
          <Kpi label={isZh ? "已发布（AI 可读）" : "Published (AI-readable)"} value={audit.published} />
          <Kpi label={isZh ? "草稿未发布" : "Drafts unpublished"} value={audit.unpublished} />
          <Kpi label={isZh ? "待处理建议" : "Pending suggestions"} value={audit.pendingSuggestions} />
        </InlineGrid>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              {isZh ? `发现（${audit.issues.length}）` : `Findings (${audit.issues.length})`}
            </Text>
            {audit.issues.length === 0 ? (
              <Text as="p" tone="subdued">
                {isZh
                  ? `没有发现冲突或缺口：已发布的 ${audit.published} 条事实与店铺政策页一致。`
                  : `No conflicts or gaps detected: ${audit.published} published fact(s) match the storefront policies.`}
              </Text>
            ) : (
              audit.issues.map((issue, idx) => {
                const tone =
                  issue.severity === "fail"
                    ? ("critical" as const)
                    : issue.severity === "warn"
                      ? ("attention" as const)
                      : ("info" as const);
                return (
                  <div
                    key={idx}
                    style={{ borderTop: idx === 0 ? "none" : "1px solid #E1E3E5", paddingTop: idx === 0 ? 0 : 12 }}
                  >
                    <InlineStack gap="200" blockAlign="center">
                      <Badge tone={tone}>{issue.severity.toUpperCase()}</Badge>
                      <Text as="span" fontWeight="semibold">
                        {issue.label}
                      </Text>
                    </InlineStack>
                    <Text as="p" tone="subdued">
                      {issue.detail}
                    </Text>
                  </div>
                );
              })
            )}
          </BlockStack>
        </Card>

        <Card>
          <BlockStack gap="300">
            <Text as="h2" variant="headingMd">
              {isZh ? `事实列表（${audit.total}，源域名 ${domain}）` : `Facts (${audit.total}, storefront ${domain})`}
            </Text>
            {audit.facts.length === 0 ? (
              <Text as="p" tone="subdued">
                {isZh
                  ? "没有读取到任何事实。请确认已授予 read_metaobjects 权限并重新授权应用。"
                  : "No facts found. Confirm the read_metaobjects scope is granted and re-authorize the app."}
              </Text>
            ) : (
              audit.facts.slice(0, 100).map((fact) => (
                <div key={fact.id || fact.handle} style={{ borderTop: "1px solid #E1E3E5", paddingTop: 10 }}>
                  <InlineStack gap="200" blockAlign="center" wrap>
                    <Text as="span" fontWeight="semibold">
                      {fact.title}
                    </Text>
                    <Badge tone={fact.published ? "success" : "attention"}>
                      {fact.published ? (isZh ? "已发布" : "published") : isZh ? "草稿" : "draft"}
                    </Badge>
                    <Badge>{fact.source}</Badge>
                    {fact.hasPendingSuggestion && (
                      <Badge tone="attention">{isZh ? "有待接受建议" : "pending suggestion"}</Badge>
                    )}
                  </InlineStack>
                  <Text as="p" tone="subdued">
                    {fact.isAdminPointer ? fact.value : fact.value.slice(0, 240)}
                  </Text>
                </div>
              ))
            )}
          </BlockStack>
        </Card>
      </BlockStack>
    </Page>
  );
}
