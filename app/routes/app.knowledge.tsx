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
          ? "核对 Shopify Knowledge Base 里 AI 智能体实际能读到的店铺事实：发布状态、与政策页的一致性、过期与冲突"
          : "Check the store facts AI agents actually read from Shopify's Knowledge Base: publish status, policy-page conflicts, stale dates and gaps"
      }
      backAction={{ content: isZh ? "返回仪表盘" : "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        <Banner tone="info">
          <p>
            {isZh
              ? "Shopify 已于 2026-10 把 Knowledge Base 内置到后台（Sales channels → Agentic → Knowledge base），独立 App 将于 2027-01-15 下线。AI 智能体通过 Storefront MCP 读取这些事实；只改政策页不会自动同步到已发布的事实。"
              : "Shopify moved Knowledge Base into the admin (Sales channels → Agentic → Knowledge base) in Oct 2026; the standalone app ends Jan 15, 2027. AI agents read these facts via Storefront MCP — editing a policy page does not automatically update published facts."}
          </p>
        </Banner>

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
