import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigation, useRouteError, useSubmit } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  InlineGrid,
  InlineStack,
  Page,
  Text,
} from "@shopify/polaris";
import { authenticate, getMonthlyShopSettings, isWhitelistedStagingShop, resolveHighestPlanFromSubs } from "../shopify.server";
import prisma from "../db.server";

const ACTIVE_SUBSCRIPTIONS_QUERY = `#graphql
  query GetActiveSubscriptions {
    currentAppInstallation {
      activeSubscriptions {
        id
        name
        status
        test
      }
    }
  }
`;

export const action = async ({ request }: ActionFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  if (!isWhitelistedStagingShop(session.shop)) {
    return json({ ok: false }, { status: 403 });
  }
  const formData = await request.formData();
  const targetPlan = String(formData.get("plan") || "PRO").toUpperCase();
  if (!["FREE", "STARTER", "PRO", "SCALE"].includes(targetPlan)) {
    return json({ ok: false }, { status: 400 });
  }
  await prisma.shopSettings.upsert({
    where: { shop: session.shop },
    update: { plan: targetPlan },
    create: { shop: session.shop, plan: targetPlan },
  });
  return json({ ok: true, plan: targetPlan });
};

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const shopHandle = shop.replace(".myshopify.com", "");
  const isStaging = isWhitelistedStagingShop(shop);
  const managedPricingUrl = `https://admin.shopify.com/store/${shopHandle}/charges/ai-search-optimizer-geo/pricing_plans`;

  const existingSettings = await getMonthlyShopSettings(shop);

  let activePlan = existingSettings.plan || "FREE";
  let billingError = "";

  if (!isStaging) {
    try {
      const res = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
      const data = (await res.json()) as {
        data?: {
          currentAppInstallation?: {
            activeSubscriptions?: Array<{ name: string; status: string }>;
          } | null;
        };
        errors?: Array<{ message: string }>;
      };
      if (
        (data.errors && data.errors.length > 0) ||
        !data.data?.currentAppInstallation?.activeSubscriptions
      ) {
        throw new Error(
          data.errors?.map((e) => e.message).join("; ") ||
            "Unable to verify active subscriptions from Shopify"
        );
      }
      activePlan = resolveHighestPlanFromSubs(
        data.data.currentAppInstallation.activeSubscriptions,
        existingSettings.plan
      );
      await prisma.shopSettings.upsert({
        where: { shop },
        update: { plan: activePlan },
        create: { shop, plan: activePlan },
      });
    } catch (err) {
      if (err instanceof Response) throw err;
      console.error("GetActiveSubscriptions error (preserving existing plan):", err);
      billingError = err instanceof Error ? err.message : String(err);
    }
  }

  return json({ activePlan, billingError, managedPricingUrl, isStaging });
};

export default function BillingPage() {
  const { activePlan, billingError, managedPricingUrl, isStaging } =
    useLoaderData<typeof loader>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const isBusy = navigation.state !== "idle";

  const handleStagingSwitch = (plan: "FREE" | "STARTER" | "PRO" | "SCALE") => {
    const fd = new FormData();
    fd.append("plan", plan);
    submit(fd, { method: "post" });
  };

  return (
    <Page
      title="Plans & Billing"
      subtitle="Choose the right plan to scale your store's visibility across ChatGPT, Perplexity & Google AI"
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        {isStaging && (
          <Banner tone="info" title="Staging 测试环境快捷切换（仅 Staging 可见）">
            <InlineStack gap="200" blockAlign="center">
              <Button
                size="slim"
                disabled={isBusy || activePlan === "FREE"}
                onClick={() => handleStagingSwitch("FREE")}
              >
                切到 Free
              </Button>
              <Button
                size="slim"
                disabled={isBusy || activePlan === "STARTER"}
                onClick={() => handleStagingSwitch("STARTER")}
              >
                切到 Starter
              </Button>
              <Button
                size="slim"
                disabled={isBusy || activePlan === "PRO"}
                onClick={() => handleStagingSwitch("PRO")}
              >
                切到 Pro
              </Button>
              <Button
                size="slim"
                variant="primary"
                disabled={isBusy || activePlan === "SCALE"}
                onClick={() => handleStagingSwitch("SCALE")}
              >
                💎 切到 Scale ($99)
              </Button>
            </InlineStack>
          </Banner>
        )}

        {billingError && (
          <Banner tone="warning" title="Billing status note">
            <p>{billingError}</p>
          </Banner>
        )}

        <InlineGrid columns={{ xs: 1, md: 4 }} gap="400">
          {/* 1. Free — 清爽银白入门风 */}
          <div
            className="rp-plan-card"
            style={{
              background: "linear-gradient(180deg, #ffffff 0%, #f8fafc 100%)",
              border: "1px solid #cbd5e1",
              borderTop: "4px solid #64748b",
            }}
          >
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <span style={{ fontSize: "20px", fontWeight: 700, color: "#0f172a" }}>
                  Free
                </span>
                {activePlan === "FREE" ? (
                  <Badge tone="success">Current</Badge>
                ) : (
                  <span className="rp-pill" style={{ background: "#f1f5f9", color: "#475569" }}>
                    STARTER KIT
                  </span>
                )}
              </InlineStack>
              <div style={{ marginTop: "14px", fontSize: "34px", fontWeight: 800, color: "#0f172a" }}>
                $0
                <span style={{ fontSize: "14px", fontWeight: 400, color: "#64748b" }}>
                  {" "}
                  / month
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "#64748b", marginTop: "4px" }}>
                Explore AI search readiness for free
              </div>
              <ul className="rp-check-list" style={{ color: "#334155" }}>
                <li>✓ Full store GEO Score &amp; AI Engine audit</li>
                <li>✓ Up to 5 AI product optimizations</li>
                <li>✓ 4 AI Image Credits / mo (4× 1K or 2× 2K)</li>
                <li>✓ Top 5 Live AI Rank check (Last 3 history)</li>
                <li>✓ Visual Search Image Alt-Text sync</li>
                <li>✓ Hosted llms.txt &amp; Theme JSON-LD Embed</li>
              </ul>
            </div>
            <Button
              fullWidth
              disabled={activePlan === "FREE"}
              url={managedPricingUrl}
              target="_top"
            >
              {activePlan === "FREE" ? "Active Plan" : "Downgrade to Free"}
            </Button>
          </div>

          {/* 2. Starter — 深邃靛蓝翡翠绿主推卡 */}
          <div
            className="rp-plan-card rp-plan-featured"
            style={{
              background:
                "radial-gradient(circle at 90% 10%, rgba(16, 185, 129, 0.25) 0%, transparent 50%), linear-gradient(180deg, #0f172a 0%, #0b2926 100%)",
              border: "2px solid #10b981",
              boxShadow: "0 18px 38px rgba(16, 185, 129, 0.2)",
            }}
          >
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <span style={{ fontSize: "20px", fontWeight: 700, color: "#ffffff" }}>
                  Starter
                </span>
                <span
                  style={{
                    background: "rgba(16, 185, 129, 0.22)",
                    color: "#6ee7b7",
                    border: "1px solid rgba(52, 211, 153, 0.55)",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    fontSize: "11px",
                    fontWeight: 700,
                  }}
                >
                  {activePlan === "STARTER" ? "CURRENT PLAN" : "MOST POPULAR"}
                </span>
              </InlineStack>
              <div
                style={{
                  marginTop: "14px",
                  fontSize: "34px",
                  fontWeight: 800,
                  color: "#ffffff",
                }}
              >
                $19
                <span style={{ fontSize: "14px", fontWeight: 400, color: "#94a3b8" }}>
                  {" "}
                  / month
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "#94a3b8", marginTop: "4px" }}>
                Best for growing Shopify brands
              </div>
              <ul className="rp-check-list" style={{ color: "#e2e8f0" }}>
                <li>✦ Up to 200 AI product optimizations / mo</li>
                <li>✦ 60 AI Image Credits / mo (1K=1cr, 2K=2cr)</li>
                <li>✦ Live AI Rank History (25 checks) &amp; Traffic Breakdown</li>
                <li>✦ Batch Optimize &amp; Visible FAQ Accordion</li>
                <li>✦ 6-language AI output (EN/ZH/DE/FR/ES/JA) &amp; Voice</li>
                <li>✦ llms.txt + llms-full.txt (with Collections)</li>
                <li>✦ Real-time products/update auto-sync</li>
              </ul>
            </div>
            <Button
              variant="primary"
              fullWidth
              disabled={activePlan === "STARTER"}
              url={managedPricingUrl}
              target="_top"
            >
              {activePlan === "STARTER"
                ? "Active Plan"
                : activePlan === "PRO" || activePlan === "SCALE"
                  ? "Downgrade to Starter"
                  : "Upgrade to Starter"}
            </Button>
          </div>

          {/* 3. Pro — 皇家紫金尊享旗舰卡 */}
          <div
            className="rp-plan-card"
            style={{
              background:
                "linear-gradient(180deg, #faf5ff 0%, #ffffff 45%, #f5f3ff 100%)",
              border: "1.5px solid #c4b5fd",
              borderTop: "4px solid #7c3aed",
              boxShadow: "0 12px 28px rgba(124, 58, 237, 0.1)",
            }}
          >
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <span style={{ fontSize: "20px", fontWeight: 700, color: "#4c1d95" }}>
                  Pro
                </span>
                <span
                  style={{
                    background: "linear-gradient(90deg, #7c3aed 0%, #4f46e5 100%)",
                    color: "#ffffff",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    fontSize: "11px",
                    fontWeight: 700,
                  }}
                >
                  {activePlan === "PRO" ? "CURRENT PLAN" : "FULL POWER"}
                </span>
              </InlineStack>
              <div style={{ marginTop: "14px", fontSize: "34px", fontWeight: 800, color: "#2e1065" }}>
                $49
                <span style={{ fontSize: "14px", fontWeight: 400, color: "#6d28d9" }}>
                  {" "}
                  / month
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "#6d28d9", marginTop: "4px" }}>
                Unlimited scale &amp; AI Citation intelligence
              </div>
              <ul className="rp-check-list" style={{ color: "#3b0764" }}>
                <li>★ Unlimited AI product optimizations</li>
                <li>★ 200 AI Image Credits / mo + Top-Ranking Director</li>
                <li>★ Full Live AI Rank History (200 checks + Trend Chart)</li>
                <li>★ Competitor Gap Analysis + 1-Click Auto-Fix Loop</li>
                <li>★ Auto-Pilot (auto-optimize new products)</li>
                <li>★ Priority email &amp; schema support</li>
              </ul>
            </div>
            <Button
              variant="primary"
              fullWidth
              disabled={activePlan === "PRO"}
              url={managedPricingUrl}
              target="_top"
            >
              {activePlan === "PRO"
                ? "Active Plan"
                : activePlan === "SCALE"
                  ? "Downgrade to Pro"
                  : "Upgrade to Pro"}
            </Button>
          </div>

          {/* 4. Scale — 黑金旗舰 AI 货架赢单档 ($99/mo) */}
          <div
            className="rp-plan-card"
            style={{
              background:
                "linear-gradient(180deg, #0f172a 0%, #1e1b4b 100%)",
              border: "2px solid #f59e0b",
              color: "#ffffff",
              boxShadow: "0 16px 36px rgba(245, 158, 11, 0.18)",
            }}
          >
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <span style={{ fontSize: "20px", fontWeight: 700, color: "#fef3c7" }}>
                  Scale
                </span>
                <span
                  style={{
                    background: "linear-gradient(90deg, #f59e0b 0%, #d97706 100%)",
                    color: "#0f172a",
                    padding: "3px 10px",
                    borderRadius: "999px",
                    fontSize: "11px",
                    fontWeight: 800,
                  }}
                >
                  {activePlan === "SCALE" ? "CURRENT PLAN" : "AI SHELF WIN"}
                </span>
              </InlineStack>
              <div style={{ marginTop: "14px", fontSize: "34px", fontWeight: 800, color: "#ffffff" }}>
                $99
                <span style={{ fontSize: "14px", fontWeight: 400, color: "#cbd5e1" }}>
                  {" "}
                  / month
                </span>
              </div>
              <div style={{ fontSize: "12px", color: "#fde68a", marginTop: "4px" }}>
                For high-volume brands winning AI commerce
              </div>
              <ul className="rp-check-list" style={{ color: "#f1f5f9" }}>
                <li>💎 Unlimited AI product optimizations + Auto-Pilot</li>
                <li>💎 500 AI Image Credits / mo (GEO-synced JSON-LD)</li>
                <li>💎 1,000 Live AI Rank &amp; Fact-Check audits / mo</li>
                <li>💎 500 Rank History records + Trend Chart</li>
                <li>💎 Dedicated priority support</li>
              </ul>
            </div>
            <Button
              variant="primary"
              fullWidth
              disabled={activePlan === "SCALE"}
              url={managedPricingUrl}
              target="_top"
            >
              {activePlan === "SCALE" ? "Active Plan" : "Upgrade to Scale"}
            </Button>
          </div>
        </InlineGrid>
      </BlockStack>
    </Page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
