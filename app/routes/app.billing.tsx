import { Link } from "@remix-run/react";
import { markOnce, monthlyUSD } from "../services/merchant-metrics";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData, useNavigation, useRouteError, useSubmit } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import {
  Badge,
  Banner,
  BlockStack,
  Button,
  InlineStack,
  Page,
} from "@shopify/polaris";
import { PLAN_LIMITS, AI_QUERY_LIMITS, IMAGE_GEN_LIMITS, RANK_HISTORY_LIMITS, authenticate, getMonthlyShopSettings, isWhitelistedStagingShop, resolveHighestPlanFromSubs } from "../shopify.server";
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
  // Test billing requires both a staging app URL and a whitelisted shop.
  const isStagingTestShop = isWhitelistedStagingShop(shop);
  const managedPricingUrl = `https://admin.shopify.com/store/${shopHandle}/charges/ai-search-optimizer-geo/pricing_plans`;

  const existingSettings = await getMonthlyShopSettings(shop);

  let activePlan = existingSettings.plan || "FREE";
  let billingError = "";

  if (!isStagingTestShop) {
    try {
      const res = await admin.graphql(ACTIVE_SUBSCRIPTIONS_QUERY);
      const data = (await res.json()) as {
        data?: {
          currentAppInstallation?: {
            activeSubscriptions?: Array<{ name: string; status: string; test: boolean }>;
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
      const live = data.data.currentAppInstallation.activeSubscriptions.filter(sub => sub.test === false);
      if (resolveHighestPlanFromSubs(live) !== "FREE") await markOnce(prisma, shop, "firstSubscriptionAt");
    } catch (err) {
      if (err instanceof Response) throw err;
      console.error("GetActiveSubscriptions error (preserving existing plan):", err);
      billingError = err instanceof Error ? err.message : String(err);
    }
  }

  const plans = (["FREE", "STARTER", "PRO", "SCALE"] as const)
    .filter(id => id !== "SCALE" || isStagingTestShop || activePlan === "SCALE" || process.env.SHOPIFY_SCALE_PUBLISHED === "true")
    .map(id => ({
    id, price: monthlyUSD[id], optimizations: PLAN_LIMITS[id],
    queries: AI_QUERY_LIMITS[id], images: IMAGE_GEN_LIMITS[id], history: RANK_HISTORY_LIMITS[id],
  }));
  return json({ plans, activePlan, billingError, managedPricingUrl, isStaging: isStagingTestShop });
};

export default function BillingPage() {
  const { plans, activePlan, billingError, managedPricingUrl, isStaging: isStagingTestShop } =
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
      title="Settings & Billing"
      subtitle="Choose the right plan to scale your store's visibility across ChatGPT, Perplexity & Google AI"
      backAction={{ content: "Dashboard", url: "/app" }}
    >
      <BlockStack gap="500">
        <nav className="rp-shortcuts" aria-label="Settings">
          <Link to="/app/optimizer#preferences">AI preferences</Link>
          <Link to="/app/price-guard#price-alerts">Price alerts</Link>
          <Link to="/app/citation#saved-checks">Scheduled searches</Link>
          <Link to="/app/knowledge">Knowledge base</Link>
          <Link to="/app/llms">llms.txt</Link>
          <Link to="/app/reports">Weekly email</Link>
        </nav>
        {isStagingTestShop && (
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

        <section className="rp-billing-intro">
          <div><small>YOUR PLAN</small><h2>{activePlan}</h2></div>
          <p>Monthly allowances in USD. Shopify confirms the price and billing terms before you switch.</p>
        </section>
        <div className="rp-pricing">
          {plans.map(plan => (
            <section key={plan.id} className="rp-plan" data-current={plan.id === activePlan}>
              <div className="rp-row">
                <strong>{plan.id}</strong>
                {plan.id === activePlan && <Badge tone="success">Current</Badge>}
              </div>
              <h2><span>${plan.price}</span> / month</h2>
              <dl>
                {[
                  ["Product optimizations", plan.optimizations.toLocaleString("en-US")],
                  ["AI queries", plan.queries],
                  ["Image credits", plan.images],
                  ["Rank history shown", plan.history],
                  ["Auto-Pilot", ["PRO", "SCALE"].includes(plan.id) ? "Yes" : "No"],
                ].map(([label, value]) => (
                  <div key={label} className="rp-row"><dt>{label}</dt><dd>{value}</dd></div>
                ))}
              </dl>
              <Button fullWidth disabled={plan.id === activePlan} url={managedPricingUrl} target="_top">
                {plan.id === activePlan ? "Current plan" : "Compare on Shopify"}
              </Button>
            </section>
          ))}
        </div>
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
