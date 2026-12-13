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

const CREATE_SUBSCRIPTION_MUTATION = `#graphql
  mutation CreateAppSubscription(
    $name: String!
    $returnUrl: URL!
    $test: Boolean!
    $amount: Decimal!
  ) {
    appSubscriptionCreate(
      name: $name
      returnUrl: $returnUrl
      test: $test
      lineItems: [
        {
          plan: {
            appRecurringPricingDetails: {
              price: { amount: $amount, currencyCode: USD }
              interval: EVERY_30_DAYS
            }
          }
        }
      ]
    ) {
      confirmationUrl
      userErrors {
        field
        message
      }
    }
  }
`;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;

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
      activePlan = active.name === PRO_PLAN ? "PRO" : "STARTER";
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

  return json({ activePlan, billingError });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, session, redirect } = await authenticate.admin(request);
  const formData = await request.formData();
  const selected = String(formData.get("plan") || "");

  const planConfig =
    selected === "PRO"
      ? { name: PRO_PLAN, amount: 49.0 }
      : selected === "STARTER"
        ? { name: STARTER_PLAN, amount: 19.0 }
        : null;

  if (!planConfig) {
    return json({ error: "Invalid plan selected" }, { status: 400 });
  }

  const shopHandle = session.shop.replace(".myshopify.com", "");
  const returnUrl = `https://admin.shopify.com/store/${shopHandle}/apps/ai-search-optimizer-geo/app/billing`;

  try {
    const res = await admin.graphql(CREATE_SUBSCRIPTION_MUTATION, {
      variables: {
        name: planConfig.name,
        returnUrl,
        test: isTestBilling(),
        amount: planConfig.amount,
      },
    });

    const result = (await res.json()) as {
      data?: {
        appSubscriptionCreate?: {
          confirmationUrl?: string | null;
          userErrors?: Array<{ field?: string[]; message: string }>;
        };
      };
      errors?: Array<{ message: string }>;
    };

    const topErrors = result.errors?.map((e) => e.message).join("; ");
    if (topErrors) {
      return json({ error: topErrors }, { status: 400 });
    }

    const userErrors = result.data?.appSubscriptionCreate?.userErrors || [];
    if (userErrors.length > 0) {
      return json(
        { error: userErrors.map((e) => e.message).join("; ") },
        { status: 400 }
      );
    }

    const confirmationUrl = result.data?.appSubscriptionCreate?.confirmationUrl;
    if (!confirmationUrl) {
      return json(
        { error: "Shopify did not return a confirmationUrl." },
        { status: 400 }
      );
    }

    return redirect(confirmationUrl, { target: "_top" });
  } catch (err) {
    if (err instanceof Response) throw err;
    console.error("CreateAppSubscription error:", err);
    return json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 400 }
    );
  }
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
