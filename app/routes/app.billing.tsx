import type { HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useRouteError } from "@remix-run/react";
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
import { authenticate, PRO_PLAN, STARTER_PLAN } from "../shopify.server";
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

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const shopHandle = shop.replace(".myshopify.com", "");
  // Shopify Managed Pricing 官方托管定价页地址
  const managedPricingUrl = `https://admin.shopify.com/store/${shopHandle}/charges/ai-search-optimizer-geo/pricing_plans`;

  let activePlan = "FREE";
  let billingError = "";

  try {
    const res = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
    const data = (await res.json()) as {
      data?: {
        currentAppInstallation?: {
          activeSubscriptions?: Array<{ name: string; status: string }>;
        };
      };
    };
    const subs = data.data?.currentAppInstallation?.activeSubscriptions || [];
    const active = subs.find((s) => s.status === "ACTIVE");
    if (active) {
      const lower = active.name.toLowerCase();
      if (lower.includes("pro") || active.name === PRO_PLAN) {
        activePlan = "PRO";
      } else if (lower.includes("starter") || active.name === STARTER_PLAN) {
        activePlan = "STARTER";
      } else {
        activePlan = "FREE";
      }
    }
  } catch (err) {
    if (err instanceof Response) throw err;
    console.error("GetActiveSubscriptions error:", err);
    billingError = err instanceof Error ? err.message : String(err);
  }

  await prisma.shopSettings.upsert({
    where: { shop },
    update: { plan: activePlan },
    create: { shop, plan: activePlan },
  });

  return json({ activePlan, billingError, managedPricingUrl });
};

export default function BillingPage() {
  const { activePlan, billingError, managedPricingUrl } =
    useLoaderData<typeof loader>();

  return (
    <Page
      title="Plans & Billing"
      subtitle="Scale your store's AI search visibility across ChatGPT, Perplexity & Google AI"
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        {billingError && (
          <Banner tone="warning" title="Billing status note">
            <p>{billingError}</p>
          </Banner>
        )}

        <InlineGrid columns={{ xs: 1, md: 3 }} gap="500">
          <div className="rp-plan-card">
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingLg">
                  Free
                </Text>
                {activePlan === "FREE" && <Badge tone="success">Current</Badge>}
              </InlineStack>
              <div style={{ marginTop: "14px", fontSize: "34px", fontWeight: 800 }}>
                $0
                <span style={{ fontSize: "14px", fontWeight: 400, color: "#64748b" }}>
                  {" "}
                  / month
                </span>
              </div>
              <ul className="rp-check-list" style={{ color: "#334155" }}>
                <li>✓ Full store GEO Score audit</li>
                <li>✓ Up to 5 AI product optimizations</li>
                <li>✓ Hosted llms.txt endpoint</li>
                <li>✓ Theme App Extension JSON-LD</li>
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

          <div className="rp-plan-card rp-plan-featured">
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <span style={{ fontSize: "20px", fontWeight: 700, color: "#fff" }}>
                  Starter
                </span>
                <span
                  style={{
                    background: "rgba(16, 185, 129, 0.2)",
                    color: "#6ee7b7",
                    border: "1px solid rgba(52, 211, 153, 0.5)",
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
              <ul className="rp-check-list" style={{ color: "#e2e8f0" }}>
                <li>✦ Up to 200 AI product optimizations</li>
                <li>✦ 1-Click Batch Optimize mode</li>
                <li>✦ Product + FAQPage JSON-LD Schema</li>
                <li>✦ Auto-synced llms.txt directory</li>
              </ul>
            </div>
            <Button
              variant="primary"
              fullWidth
              disabled={activePlan === "STARTER"}
              url={managedPricingUrl}
              target="_top"
            >
              {activePlan === "STARTER" ? "Active Plan" : "Upgrade to Starter"}
            </Button>
          </div>

          <div className="rp-plan-card">
            <div>
              <InlineStack align="space-between" blockAlign="center">
                <Text as="h2" variant="headingLg">
                  Pro
                </Text>
                {activePlan === "PRO" && <Badge tone="success">Current</Badge>}
              </InlineStack>
              <div style={{ marginTop: "14px", fontSize: "34px", fontWeight: 800 }}>
                $49
                <span style={{ fontSize: "14px", fontWeight: 400, color: "#64748b" }}>
                  {" "}
                  / month
                </span>
              </div>
              <ul className="rp-check-list" style={{ color: "#334155" }}>
                <li>✓ Unlimited AI product optimizations</li>
                <li>✓ Priority LLM generation quality</li>
                <li>✓ Full catalog batch automation</li>
                <li>✓ Priority email support</li>
              </ul>
            </div>
            <Button
              variant="primary"
              fullWidth
              disabled={activePlan === "PRO"}
              url={managedPricingUrl}
              target="_top"
            >
              {activePlan === "PRO" ? "Active Plan" : "Upgrade to Pro"}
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
