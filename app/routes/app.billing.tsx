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
  Card,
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
    // Shopify App Bridge 跳转依赖抛出的 Response，必须原样继续抛出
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
      subtitle="Upgrade to unlock bulk AI search optimization across your entire catalog"
    >
      <BlockStack gap="400">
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

        <InlineGrid columns={{ xs: 1, md: 3 }} gap="400">
          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between">
                <Text as="h2" variant="headingMd">
                  Free
                </Text>
                {activePlan === "FREE" && <Badge tone="success">Current</Badge>}
              </InlineStack>
              <Text as="p" variant="heading2xl">
                $0{" "}
                <Text as="span" variant="bodySm">
                  / month
                </Text>
              </Text>
              <Text as="p" variant="bodySm">
                • Full store GEO Score audit
                <br />• Up to 5 AI product optimizations
                <br />• Hosted llms.txt endpoint
              </Text>
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between">
                <Text as="h2" variant="headingMd">
                  Starter
                </Text>
                {activePlan === "STARTER" && (
                  <Badge tone="success">Current</Badge>
                )}
              </InlineStack>
              <Text as="p" variant="heading2xl">
                $19{" "}
                <Text as="span" variant="bodySm">
                  / month
                </Text>
              </Text>
              <Text as="p" variant="bodySm">
                • Up to 200 AI product optimizations
                <br />• Auto JSON-LD Product + FAQ Schema
                <br />• Auto-synced llms.txt
              </Text>
              <Button
                variant="primary"
                disabled={activePlan === "STARTER" || isSubmitting}
                loading={isSubmitting && submittingPlan === "STARTER"}
                onClick={() => upgrade("STARTER")}
              >
                {activePlan === "STARTER"
                  ? "Active Plan"
                  : "Upgrade to Starter"}
              </Button>
            </BlockStack>
          </Card>

          <Card>
            <BlockStack gap="300">
              <InlineStack align="space-between">
                <Text as="h2" variant="headingMd">
                  Pro
                </Text>
                {activePlan === "PRO" && <Badge tone="success">Current</Badge>}
              </InlineStack>
              <Text as="p" variant="heading2xl">
                $49{" "}
                <Text as="span" variant="bodySm">
                  / month
                </Text>
              </Text>
              <Text as="p" variant="bodySm">
                • Unlimited AI product optimizations
                <br />• Priority LLM model quality
                <br />• Dedicated support &amp; custom rules
              </Text>
              <Button
                variant="primary"
                disabled={activePlan === "PRO" || isSubmitting}
                loading={isSubmitting && submittingPlan === "PRO"}
                onClick={() => upgrade("PRO")}
              >
                {activePlan === "PRO" ? "Active Plan" : "Upgrade to Pro"}
              </Button>
            </BlockStack>
          </Card>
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
