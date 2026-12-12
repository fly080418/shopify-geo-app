import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useSubmit } from "@remix-run/react";
import {
  Badge,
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

  const { hasActivePayment, appSubscriptions } = await billing.check({
    plans: [STARTER_PLAN, PRO_PLAN],
    isTest: isTestBilling(),
  });

  let activePlan = "FREE";
  if (hasActivePayment && appSubscriptions.length > 0) {
    const name = appSubscriptions[0].name;
    activePlan = name === PRO_PLAN ? "PRO" : "STARTER";
  }

  await prisma.shopSettings.upsert({
    where: { shop },
    update: { plan: activePlan },
    create: { shop, plan: activePlan },
  });

  return json({ activePlan });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { billing } = await authenticate.admin(request);
  const formData = await request.formData();
  const selected = String(formData.get("plan") || "");

  if (selected === "STARTER") {
    return billing.request({
      plan: STARTER_PLAN,
      isTest: isTestBilling(),
    });
  }

  if (selected === "PRO") {
    return billing.request({
      plan: PRO_PLAN,
      isTest: isTestBilling(),
    });
  }

  return json({ ok: true });
};

export default function BillingPage() {
  const { activePlan } = useLoaderData<typeof loader>();
  const submit = useSubmit();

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
              $0 <Text as="span" variant="bodySm">/ month</Text>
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
              {activePlan === "STARTER" && <Badge tone="success">Current</Badge>}
            </InlineStack>
            <Text as="p" variant="heading2xl">
              $19 <Text as="span" variant="bodySm">/ month</Text>
            </Text>
            <Text as="p" variant="bodySm">
              • Up to 200 AI product optimizations
              <br />• Auto JSON-LD Product + FAQ Schema
              <br />• Auto-synced llms.txt
            </Text>
            <Button
              variant="primary"
              disabled={activePlan === "STARTER"}
              onClick={() => upgrade("STARTER")}
            >
              {activePlan === "STARTER" ? "Active Plan" : "Upgrade to Starter"}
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
              $49 <Text as="span" variant="bodySm">/ month</Text>
            </Text>
            <Text as="p" variant="bodySm">
              • Unlimited AI product optimizations
              <br />• Priority LLM model quality
              <br />• Dedicated support &amp; custom rules
            </Text>
            <Button
              variant="primary"
              disabled={activePlan === "PRO"}
              onClick={() => upgrade("PRO")}
            >
              {activePlan === "PRO" ? "Active Plan" : "Upgrade to Pro"}
            </Button>
          </BlockStack>
        </Card>
      </InlineGrid>
    </Page>
  );
}
