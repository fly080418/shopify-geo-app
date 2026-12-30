import { useState } from "react";
import type { LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { useLoaderData } from "@remix-run/react";
import {
  Badge,
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const settings = await prisma.shopSettings
    .findUnique({ where: { shop: session.shop }, select: { primaryDomain: true } })
    .catch(() => null);
  const domain = (settings?.primaryDomain || session.shop).replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const defaultStoreName = domain.replace(/\.myshopify\.com$/i, "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  return json({
    shop: session.shop,
    domain,
    defaultStoreName: defaultStoreName ? defaultStoreName.replace(/\b\w/g, (c) => c.toUpperCase()) : "My Shopify Store",
  });
};

export default function PolicyTaxGuardPage() {
  const { domain: initialDomain, defaultStoreName } = useLoaderData<typeof loader>();

  const [storeName, setStoreName] = useState(defaultStoreName);
  const [domain, setDomain] = useState(initialDomain);
  const [supportEmail, setSupportEmail] = useState(`support@${initialDomain}`);
  const [market, setMarket] = useState("US");
  const [currency, setCurrency] = useState("USD");
  const [returnDays, setReturnDays] = useState("30");
  const [returnFees, setReturnFees] = useState("defective_only");
  const [handlingDays, setHandlingDays] = useState("2");
  const [transitMin, setTransitMin] = useState("5");
  const [transitMax, setTransitMax] = useState("10");
  const [shippingRate, setShippingRate] = useState("6.99");
  const [freeShippingMin, setFreeShippingMin] = useState("59");
  const [taxMode, setTaxMode] = useState("ddp");
  const [copiedKey, setCopiedKey] = useState("");

  // Tax threshold quick check state
  const [taxRegion, setTaxRegion] = useState("us-standard");
  const [annualSales, setAnnualSales] = useState("25000");
  const [annualOrders, setAnnualOrders] = useState("150");

  const sym = currency === "EUR" ? "€" : currency === "GBP" ? "£" : "$";
  const cleanDomain = (domain || "yourstore.com").replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  const siteUrl = `https://${cleanDomain}`;
  const daysNum = Math.max(7, Math.min(365, Number(returnDays) || 30));
  const handleNum = Math.max(1, Math.min(14, Number(handlingDays) || 2));
  const tMin = Math.max(1, Math.min(30, Number(transitMin) || 5));
  const tMax = Math.max(tMin, Math.min(45, Number(transitMax) || 10));
  const flatNum = Math.max(0, Number(shippingRate) || 0);
  const freeNum = Math.max(0, Number(freeShippingMin) || 0);

  const countryMap: Record<string, string[]> = {
    US: ["US"],
    EU: ["DE", "FR", "IT", "ES", "NL"],
    UK: ["GB"],
    GLOBAL: ["US", "GB", "DE", "FR", "CA", "AU"],
  };

  const returnFeeCopy =
    returnFees === "free"
      ? "Return shipping is FREE on eligible returns—we provide a prepaid return label once approved."
      : returnFees === "customer"
        ? "Customers are responsible for return shipping unless the item arrived damaged, defective, or incorrect."
        : "We cover 100% of return shipping for damaged, defective, or wrong items; customers cover postage for change-of-mind returns.";

  const taxCopy =
    taxMode === "ddp"
      ? "Taxes & Duties Included (DDP): Eligible orders ship Delivered Duty Paid—no surprise import fees at delivery."
      : taxMode === "ioss"
        ? "EU IOSS / UK VAT Pre-Collected: VAT is collected transparently at checkout on qualifying parcels (EU ≤ €150 / UK ≤ £135) for smooth customs clearance."
        : "Import Duties & Taxes (DDU): Destination customs duties or local VAT not collected at checkout are payable by the recipient.";

  const returnPolicyText = `Return & Refund Policy — ${storeName}
We accept returns within ${daysNum} days of delivery for unused items in original packaging with tags attached.
To initiate a return, email ${supportEmail} with your order number.
${returnFeeCopy}
Approved refunds are issued to your original payment method within 5–7 business days.`;

  const shippingPolicyText = `Shipping, Tax & Duties Policy — ${storeName}
Order processing time: ${handleNum} business day(s).
Estimated transit time: ${tMin}–${tMax} business days.
${freeNum > 0 ? `Standard shipping is ${sym}${flatNum.toFixed(2)}, and FREE on orders over ${sym}${freeNum.toFixed(2)}.` : `Standard flat-rate shipping is ${sym}${flatNum.toFixed(2)}.`}
${taxCopy}
Support: ${supportEmail}`;

  const jsonLdScript = `<script type="application/ld+json">\n${JSON.stringify(
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: storeName,
      url: siteUrl,
      email: supportEmail,
      hasMerchantReturnPolicy: {
        "@type": "MerchantReturnPolicy",
        applicableCountry: countryMap[market] || ["US"],
        returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
        merchantReturnDays: daysNum,
        returnMethod: "https://schema.org/ReturnByMail",
        returnFees: returnFees === "free" ? "https://schema.org/FreeReturn" : "https://schema.org/ReturnShippingFees",
      },
      shippingDetails: {
        "@type": "OfferShippingDetails",
        shippingRate: {
          "@type": "MonetaryAmount",
          value: flatNum.toFixed(2),
          currency,
        },
        shippingDestination: (countryMap[market] || ["US"]).map((code) => ({
          "@type": "DefinedRegion",
          addressCountry: code,
        })),
        deliveryTime: {
          "@type": "ShippingDeliveryTime",
          handlingTime: { "@type": "QuantitativeValue", minValue: 1, maxValue: handleNum, unitCode: "DAY" },
          transitTime: { "@type": "QuantitativeValue", minValue: tMin, maxValue: tMax, unitCode: "DAY" },
        },
      },
    },
    null,
    2
  )}\n</script>`;

  const salesNum = Number(annualSales) || 0;
  const ordersNum = Number(annualOrders) || 0;
  const thresholdReached =
    taxRegion === "us-standard"
      ? salesNum >= 100000 || ordersNum >= 200
      : taxRegion === "us-ca" || taxRegion === "us-tx"
        ? salesNum >= 500000
        : taxRegion === "uk-vat"
          ? salesNum >= 90000
          : salesNum >= 10000;

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    }).catch(() => {});
  };

  return (
    <Page
      title="Policy & Tax Guard"
      subtitle="Align Return, Shipping & Tax policies with Shopify JSON-LD so ChatGPT, Perplexity & Google Merchant Center quote accurate terms."
    >
      <Layout>
        <Layout.Section>
          <Banner tone="info" title="Why Policy & Tax Compliance boosts AI Search (GEO)">
            <p>
              AI shopping engines parse <strong>hasMerchantReturnPolicy</strong>, <strong>shippingDetails</strong>, and DDP tax-inclusive statements directly. Keeping your Shopify Policies, checkout tax settings, and JSON-LD identical prevents both checkout drop-offs and AI hallucinations.
            </p>
          </Banner>
        </Layout.Section>

        <Layout.Section variant="oneHalf">
          <Card>
            <BlockStack gap="400">
              <Text as="h2" variant="headingMd">
                1. Store Policy &amp; Shipping Settings
              </Text>
              <TextField label="Store / Brand Name" value={storeName} onChange={setStoreName} autoComplete="off" />
              <InlineGrid columns={2} gap="300">
                <TextField label="Store Domain" value={domain} onChange={setDomain} autoComplete="off" />
                <TextField label="Support Email" value={supportEmail} onChange={setSupportEmail} autoComplete="email" />
              </InlineGrid>
              <InlineGrid columns={2} gap="300">
                <Select
                  label="Primary Market"
                  options={[
                    { label: "United States (US)", value: "US" },
                    { label: "European Union (EU)", value: "EU" },
                    { label: "United Kingdom (UK)", value: "UK" },
                    { label: "Global (US/EU/UK)", value: "GLOBAL" },
                  ]}
                  value={market}
                  onChange={setMarket}
                />
                <Select
                  label="Currency"
                  options={[
                    { label: "USD ($)", value: "USD" },
                    { label: "EUR (€)", value: "EUR" },
                    { label: "GBP (£)", value: "GBP" },
                  ]}
                  value={currency}
                  onChange={setCurrency}
                />
              </InlineGrid>
              <InlineGrid columns={2} gap="300">
                <Select
                  label="Return Window"
                  options={[
                    { label: "14 Days", value: "14" },
                    { label: "30 Days (Recommended)", value: "30" },
                    { label: "60 Days", value: "60" },
                  ]}
                  value={returnDays}
                  onChange={setReturnDays}
                />
                <Select
                  label="Return Shipping Fee"
                  options={[
                    { label: "Free for defective only", value: "defective_only" },
                    { label: "Free return label", value: "free" },
                    { label: "Customer pays postage", value: "customer" },
                  ]}
                  value={returnFees}
                  onChange={setReturnFees}
                />
              </InlineGrid>
              <InlineGrid columns={3} gap="200">
                <TextField label="Handling (d)" type="number" value={handlingDays} onChange={setHandlingDays} autoComplete="off" />
                <TextField label="Transit Min" type="number" value={transitMin} onChange={setTransitMin} autoComplete="off" />
                <TextField label="Transit Max" type="number" value={transitMax} onChange={setTransitMax} autoComplete="off" />
              </InlineGrid>
              <InlineGrid columns={2} gap="300">
                <TextField label="Flat Shipping Rate" type="number" value={shippingRate} onChange={setShippingRate} autoComplete="off" />
                <TextField label="Free Shipping Over" type="number" value={freeShippingMin} onChange={setFreeShippingMin} autoComplete="off" />
              </InlineGrid>
              <Select
                label="Tax & Duties Mode"
                options={[
                  { label: "DDP — Taxes & Duties Included (Recommended)", value: "ddp" },
                  { label: "EU IOSS / UK VAT Pre-Collected", value: "ioss" },
                  { label: "DDU — Buyer pays local duties", value: "ddu" },
                ]}
                value={taxMode}
                onChange={setTaxMode}
              />
            </BlockStack>
          </Card>
        </Layout.Section>

        <Layout.Section variant="oneHalf">
          <BlockStack gap="400">
            <Card>
              <BlockStack gap="300">
                <InlineStack align="space-between" blockAlign="center">
                  <Text as="h2" variant="headingMd">
                    2. Shopify JSON-LD (ReturnPolicy + Shipping)
                  </Text>
                  <Badge tone="success">AI Search Ready</Badge>
                </InlineStack>
                <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                  <pre style={{ margin: 0, fontSize: 11.5, whiteSpace: "pre-wrap", maxHeight: 240, overflowY: "auto" }}>
                    {jsonLdScript}
                  </pre>
                </Box>
                <InlineStack gap="200">
                  <Button variant="primary" onClick={() => copy("jsonld", jsonLdScript)}>
                    {copiedKey === "jsonld" ? "Copied JSON-LD ✓" : "Copy JSON-LD for theme.liquid"}
                  </Button>
                  <Button onClick={() => copy("return", returnPolicyText)}>
                    {copiedKey === "return" ? "Copied Return Policy ✓" : "Copy Return Policy"}
                  </Button>
                  <Button onClick={() => copy("shipping", shippingPolicyText)}>
                    {copiedKey === "shipping" ? "Copied Shipping/Tax ✓" : "Copy Shipping & Tax"}
                  </Button>
                </InlineStack>
              </BlockStack>
            </Card>

            <Card>
              <BlockStack gap="300">
                <Text as="h2" variant="headingMd">
                  3. US / EU / UK Tax Threshold Guardrail
                </Text>
                <Select
                  label="Region"
                  options={[
                    { label: "US Standard States ($100k or 200 orders)", value: "us-standard" },
                    { label: "California / Texas ($500k sales)", value: "us-ca" },
                    { label: "UK VAT (£135 rule / £90k threshold)", value: "uk-vat" },
                    { label: "EU IOSS (€150 rule / €10k threshold)", value: "eu-ioss" },
                  ]}
                  value={taxRegion}
                  onChange={setTaxRegion}
                />
                <InlineGrid columns={2} gap="300">
                  <TextField label="Annual Sales" type="number" value={annualSales} onChange={setAnnualSales} autoComplete="off" />
                  <TextField label="Annual Orders" type="number" value={annualOrders} onChange={setAnnualOrders} autoComplete="off" />
                </InlineGrid>
                <Banner tone={thresholdReached ? "warning" : "success"}>
                  <p>
                    {thresholdReached
                      ? "Threshold likely reached: Enable tax collection in Shopify Settings → Taxes and duties, or use transparent DDP pricing."
                      : "Below economic nexus threshold: Keep tax collection OFF for this region to avoid surprise checkout fees."}
                  </p>
                </Banner>
              </BlockStack>
            </Card>
          </BlockStack>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
