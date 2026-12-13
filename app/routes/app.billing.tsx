import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "@remix-run/node";
import { json } from "@remix-run/node";
import {
  useActionData,
  useLoaderData,
  useNavigation,
  useRouteError,
  useSubmit,
} from "@remix-run/react";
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

const isTestBilling = () => process.env.SHOPIFY_BILLING_TEST !== "false";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const shop = session.shop;

  let activePlan = "FREE";
  let billingError = "";

  try {
    const { hasActivePayment, appSubscriptions } = await billing.check({
      plans: [STARTER_PLAN, PRO_PLAN],
      isTest: isTestBilling(),
    });

    if (hasActivePayment && appSubscriptions.length > 0) {
      const name = appSubscriptions[0].name;
      activePlan = name === PRO_PLAN ? "PRO" : "STARTER";
    }
  } catch (err) {
    if (err instanceof Response) throw err;
    console.error("billing.check error:", err);
    billingError = err instanceof Error ? err.message : String(err);
  }

  await prisma.shopSettings.upsert({
    where: { shop },
    update: { plan: activePlan },
    create: { shop, plan: activePlan },
  });

  return json({ activePlan, billingError });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const formData = await request.formData();
  const selected = String(formData.get("plan") || "");

  const shopHandle = session.shop.replace(".myshopify.com", "");
  const returnUrl = `https://admin.shopify.com/store/${shopHandle}/apps/ai-search-optimizer-geo/app/billing`;

  try {
    if (selected === "STARTER") {
      return await billing.request({
        plan: STARTER_PLAN,
        isTest: isTestBilling(),
        returnUrl,
      });
    }

    if (selected === "PRO") {
      return await billing.request({
        plan: PRO_PLAN,
        isTest: isTestBilling(),
        returnUrl,
      });
    }
  } catch (err) {
    if (err instanceof Response) throw err;
    console.error("billing.request error:", err);
    return json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }

  return json({ ok: true });
};

export default function BillingPage() {
  const { activePlan, billingError } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const submit = useSubmit();

  const isSubmitting = navigation.state === "submitting";
  const submittingPlan = navigation.formData?.get("plan");

  const upgrade = (plan: string) => {
    const fd = new FormData();
    fd.append("plan", plan);
    submit(fd, { method: "post" });
  };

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

        {actionData && "error" in actionData && actionData.error && (
          <Banner tone="critical" title="Unable to start subscription">
            <p>{actionData.error}</p>
          </Banner>
        )}

        <InlineGrid columns={{ xs: 1, md: 3 }} gap="500">
          {/* Free */}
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
            <Button disabled fullWidth>
              {activePlan === "FREE" ? "Active Plan" : "Included"}
            </Button>
          </div>

          {/* Starter (Most Popular 高亮) */}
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
              disabled={activePlan === "STARTER" || isSubmitting}
              loading={isSubmitting && submittingPlan === "STARTER"}
              onClick={() => upgrade("STARTER")}
            >
              {activePlan === "STARTER" ? "Active Plan" : "Upgrade to Starter"}
            </Button>
          </div>

          {/* Pro */}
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
              disabled={activePlan === "PRO" || isSubmitting}
              loading={isSubmitting && submittingPlan === "PRO"}
              onClick={() => upgrade("PRO")}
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
