import type { HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Link, Outlet, useLoaderData, useRouteError } from "@remix-run/react";
import { boundary } from "@shopify/shopify-app-remix/server";
import { AppProvider } from "@shopify/shopify-app-remix/react";
import { NavMenu } from "@shopify/app-bridge-react";
import polarisStyles from "@shopify/polaris/build/esm/styles.css?url";
import buyerStyles from "../styles/buyer.css?url";
import rankpulseStyles from "../styles/rankpulse.css?url";
import { authenticate } from "../shopify.server";
import { hardenHeaders } from "../services/security-headers.server";

export const links = () => [
  { rel: "stylesheet", href: polarisStyles },
  { rel: "stylesheet", href: rankpulseStyles },
  { rel: "stylesheet", href: buyerStyles },
];

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await authenticate.admin(request);
  return json({ apiKey: process.env.SHOPIFY_API_KEY || "" });
};

export default function AppLayout() {
  const { apiKey } = useLoaderData<typeof loader>();

  return (
    <AppProvider isEmbeddedApp apiKey={apiKey}>
      <NavMenu>
        <Link to="/app" rel="home">
          Overview
        </Link>
        <Link to="/app/price-guard">Price Guard</Link>
        <Link to="/app/citation">AI Visibility</Link>
        <Link to="/app/competitors">Competitors</Link>
        <Link to="/app/optimizer">Product Optimizer</Link>
        <Link to="/app/policy-tax">Policy &amp; Tax Guard</Link>
        <Link to="/app/geo-toolkit">GEO Toolkit</Link>
        <Link to="/app/studio">Image Studio</Link>
        <Link to="/app/reports">Reports</Link>
        <Link to="/app/billing">Settings &amp; Billing</Link>
      </NavMenu>
      <Outlet />
    </AppProvider>
  );
}

export function ErrorBoundary() {
  const error = useRouteError();
  console.error("App ErrorBoundary caught:", error);
  try {
    return boundary.error(error);
  } catch {
    return (
      <div style={{ padding: 24, fontFamily: "sans-serif" }}>
        <h2>App Error</h2>
        <pre>{error instanceof Error ? error.stack : JSON.stringify(error, null, 2)}</pre>
      </div>
    );
  }
}

export const headers: HeadersFunction = (headersArgs) => {
  return hardenHeaders(boundary.headers(headersArgs));
};
