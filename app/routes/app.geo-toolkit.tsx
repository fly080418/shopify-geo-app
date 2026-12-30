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
  Checkbox,
  InlineGrid,
  InlineStack,
  Layout,
  Page,
  Select,
  Tabs,
  Text,
  TextField,
} from "@shopify/polaris";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  buildBestOfOutreach,
  buildChatgptBusinessProfile,
  buildComparisonAndCitablePage,
  generateBuyerPrompts,
  runContentQaScore,
  vetSponsoredPlacement,
  type PlacementVettingInput,
} from "../services/geo-toolkit";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { session } = await authenticate.admin(request);
  const settings = await prisma.shopSettings
    .findUnique({ where: { shop: session.shop }, select: { primaryDomain: true } })
    .catch(() => null);
  const domain = (settings?.primaryDomain || session.shop).replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  const defaultBrand = domain.replace(/\.myshopify\.com$/i, "").replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ");
  return json({
    domain,
    defaultBrand: defaultBrand ? defaultBrand.replace(/\b\w/g, (c) => c.toUpperCase()) : "My Store",
  });
};

export default function AppGeoToolkitPage() {
  const { domain: initialDomain, defaultBrand } = useLoaderData<typeof loader>();
  const [selectedTab, setSelectedTab] = useState(0);
  const [copiedKey, setCopiedKey] = useState("");

  // 1. Buyer Prompts
  const [prCat, setPrCat] = useState("sustainable running shoes");
  const [prMarket, setPrMarket] = useState("US and Europe");
  const [prPrice, setPrPrice] = useState("under $150");
  const [prUse, setPrUse] = useState("daily travel & walking");
  const [prLang, setPrLang] = useState("en");

  // 2. Placement Vetting
  const [vetMedia, setVetMedia] = useState("IndustryBlog.com");
  const [vetPrice, setVetPrice] = useState("400");
  const [vetMatch, setVetMatch] = useState<PlacementVettingInput["industryMatch"]>("high");
  const [vetTraffic, setVetTraffic] = useState<PlacementVettingInput["realTraffic"]>("verified");
  const [vetLink, setVetLink] = useState<PlacementVettingInput["linkType"]>("editorial");
  const [vetDisc, setVetDisc] = useState(true);

  // 3. Best-Of Outreach
  const [outBrand, setOutBrand] = useState(defaultBrand);
  const [outDomain, setOutDomain] = useState(initialDomain);
  const [outUrl, setOutUrl] = useState("https://example.com/best-products-2026");
  const [outEditor, setOutEditor] = useState("Editorial Team");
  const [outMode, setOutMode] = useState<"inclusion" | "price_fix">("inclusion");
  const [outFact, setOutFact] = useState("Verified live USD pricing, 30-day free returns, and DDP tax-inclusive shipping");

  // 4. Comparison Writer
  const [cmpBrand, setCmpBrand] = useState(defaultBrand);
  const [cmpComp, setCmpComp] = useState("Top Competitor");
  const [cmpCat, setCmpCat] = useState("DTC Ecommerce");
  const [cmpBp, setCmpBp] = useState("$89 USD");
  const [cmpCp, setCmpCp] = useState("$129 USD");
  const [cmpBest, setCmpBest] = useState("Shoppers wanting transparent pricing and fast 30-day returns");
  const [cmpCon, setCmpCon] = useState("Smaller offline retail footprint compared to legacy mall brands");
  const [cmpCompBest, setCmpCompBest] = useState("Buyers who prefer in-person brick-and-mortar fitting");

  // 5. ChatGPT Business Profile
  const [bpBrand, setBpBrand] = useState(defaultBrand);
  const [bpDomain, setBpDomain] = useState(initialDomain);
  const [bpCat, setBpCat] = useState("Direct-to-Consumer Brand");
  const [bpRegion, setBpRegion] = useState("US, EU & UK");
  const [bpPrice, setBpPrice] = useState("$49–$189 USD");
  const [bpDays, setBpDays] = useState("30");
  const [bpDiff, setBpDiff] = useState("Server-rendered transparent pricing, verified materials, and DDP shipping");

  // 6. 40-Point Content QA
  const [qaBrand, setQaBrand] = useState(defaultBrand);
  const [qaKw, setQaKw] = useState("best eco sneakers");
  const [qaText, setQaText] = useState(
    `${defaultBrand} builds breathable wool sneakers under $120 with a 30-day return window and DDP shipping.\n\n• 100% traceable merino wool\n• Ships in 2 business days\n\nWhat is the honest limitation? Not designed for heavy trail running—best for city walking and travel.`
  );

  const copy = (key: string, text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(""), 1800);
    }).catch(() => {});
  };

  const tabs = [
    { id: "prompts", content: "1. Buyer Prompts" },
    { id: "vetting", content: "2. Placement Vetting" },
    { id: "outreach", content: "3. Best-Of Outreach" },
    { id: "comparison", content: "4. X vs Y Writer" },
    { id: "profile", content: "5. ChatGPT Profile" },
    { id: "qa", content: "6. 40-Pt QA" },
  ];

  const promptRows = generateBuyerPrompts({
    category: prCat,
    market: prMarket,
    priceBand: prPrice,
    useCase: prUse,
    lang: prLang === "zh" ? "zh" : "en",
  });
  const vetRes = vetSponsoredPlacement({
    mediaName: vetMedia,
    priceUsd: Number(vetPrice) || 0,
    industryMatch: vetMatch,
    realTraffic: vetTraffic,
    linkType: vetLink,
    hasDisclosure: vetDisc,
  });
  const outreachRes = buildBestOfOutreach({
    brandName: outBrand,
    domain: outDomain,
    targetUrl: outUrl,
    editorName: outEditor,
    mode: outMode,
    keyFact: outFact,
  });
  const compRes = buildComparisonAndCitablePage({
    brandName: cmpBrand,
    competitorName: cmpComp,
    category: cmpCat,
    brandPrice: cmpBp,
    compPrice: cmpCp,
    brandBestFor: cmpBest,
    brandDrawback: cmpCon,
    compBestFor: cmpCompBest,
  });
  const profileRes = buildChatgptBusinessProfile({
    brandName: bpBrand,
    domain: bpDomain,
    category: bpCat,
    targetRegion: bpRegion,
    priceRange: bpPrice,
    returnDays: Number(bpDays) || 30,
    differentiator: bpDiff,
  });
  const qaRes = runContentQaScore({ text: qaText, brandName: qaBrand, keyword: qaKw });

  return (
    <Page
      title="GEO Growth Toolkit (6-in-1)"
      subtitle="Buyer prompt research, paid placement vetting, Best-Of outreach, comparison page writer, ChatGPT Business Profile & 40-point content QA."
    >
      <Layout>
        <Layout.Section>
          <Card padding="0">
            <Tabs tabs={tabs} selected={selectedTab} onSelect={setSelectedTab}>
              <Box padding="400">
                {selectedTab === 0 && (
                  <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">Generate Buyer AI Prompts</Text>
                      <TextField label="Product Category" value={prCat} onChange={setPrCat} autoComplete="off" />
                      <TextField label="Target Market" value={prMarket} onChange={setPrMarket} autoComplete="off" />
                      <TextField label="Price Band" value={prPrice} onChange={setPrPrice} autoComplete="off" />
                      <TextField label="Primary Use Case" value={prUse} onChange={setPrUse} autoComplete="off" />
                      <Select
                        label="Prompt Language"
                        options={[
                          { label: "English (ChatGPT / Perplexity)", value: "en" },
                          { label: "简体中文 (DeepSeek / 豆包)", value: "zh" },
                        ]}
                        value={prLang}
                        onChange={setPrLang}
                      />
                    </BlockStack>
                    <BlockStack gap="300">
                      <InlineStack align="space-between" blockAlign="center">
                        <Text as="h2" variant="headingMd">10 High-Intent Buyer Prompts</Text>
                        <Button variant="primary" onClick={() => copy("prompts", promptRows.map((p) => p.prompt).join("\n"))}>
                          {copiedKey === "prompts" ? "Copied ✓" : "Copy All Prompts"}
                        </Button>
                      </InlineStack>
                      <BlockStack gap="200">
                        {promptRows.map((r) => (
                          <Box key={r.prompt} background="bg-surface-secondary" padding="200" borderRadius="200">
                            <Text as="p" variant="bodySm">
                              <strong>[{r.group}]</strong> {r.prompt}
                            </Text>
                          </Box>
                        ))}
                      </BlockStack>
                    </BlockStack>
                  </InlineGrid>
                )}

                {selectedTab === 1 && (
                  <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">Vet Paid PR / Sponsored Placements</Text>
                      <TextField label="Media / Site Name" value={vetMedia} onChange={setVetMedia} autoComplete="off" />
                      <TextField label="Quoted Price (USD)" type="number" value={vetPrice} onChange={setVetPrice} autoComplete="off" />
                      <Select
                        label="Industry Relevance"
                        options={[
                          { label: "High (Niche Vertical)", value: "high" },
                          { label: "Medium (General Business)", value: "medium" },
                          { label: "Low (Unrelated)", value: "low" },
                        ]}
                        value={vetMatch}
                        onChange={(v) => setVetMatch(v as PlacementVettingInput["industryMatch"])}
                      />
                      <Select
                        label="Verified Organic Traffic"
                        options={[
                          { label: "Verified real search traffic", value: "verified" },
                          { label: "Unknown / unverified", value: "unknown" },
                          { label: "None (link farm / wire)", value: "none" },
                        ]}
                        value={vetTraffic}
                        onChange={(v) => setVetTraffic(v as PlacementVettingInput["realTraffic"])}
                      />
                      <Select
                        label="Placement Type"
                        options={[
                          { label: "Editorial Review / Best-Of", value: "editorial" },
                          { label: "Disclosed Sponsored / Nofollow", value: "nofollow_or_sponsored" },
                          { label: "Paid Undisclosed Dofollow", value: "sponsored_dofollow" },
                          { label: "Syndicated Press Release Wire", value: "press_release_wire" },
                        ]}
                        value={vetLink}
                        onChange={(v) => setVetLink(v as PlacementVettingInput["linkType"])}
                      />
                      <Checkbox label="Properly discloses sponsored/paid relationship" checked={vetDisc} onChange={setVetDisc} />
                    </BlockStack>
                    <BlockStack gap="300">
                      <Banner tone={vetRes.verdict === "GO" ? "success" : vetRes.verdict === "CAUTION" ? "warning" : "critical"} title={`${vetRes.verdict} · Score ${vetRes.score}/100`}>
                        <BlockStack gap="100">
                          {vetRes.reasons.map((r) => (
                            <Text as="p" variant="bodySm" key={r}>{r}</Text>
                          ))}
                        </BlockStack>
                      </Banner>
                    </BlockStack>
                  </InlineGrid>
                )}

                {selectedTab === 2 && (
                  <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">Best-Of List Outreach &amp; Price Fix Email</Text>
                      <Select
                        label="Outreach Goal"
                        options={[
                          { label: "Pitch for Best-Of Roundup Inclusion", value: "inclusion" },
                          { label: "Request Outdated Price / Fact Correction", value: "price_fix" },
                        ]}
                        value={outMode}
                        onChange={(v) => setOutMode(v as "inclusion" | "price_fix")}
                      />
                      <TextField label="Brand Name" value={outBrand} onChange={setOutBrand} autoComplete="off" />
                      <TextField label="Store Domain" value={outDomain} onChange={setOutDomain} autoComplete="off" />
                      <TextField label="Target Article URL" value={outUrl} onChange={setOutUrl} autoComplete="off" />
                      <TextField label="Editor Name" value={outEditor} onChange={setOutEditor} autoComplete="off" />
                      <TextField label="Verified Fact / Current Price" value={outFact} onChange={setOutFact} autoComplete="off" />
                    </BlockStack>
                    <BlockStack gap="300">
                      <Text as="p" variant="bodyMd" fontWeight="bold">Subject: {outreachRes.subject}</Text>
                      <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                        <pre style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>{outreachRes.body}</pre>
                      </Box>
                      <Button variant="primary" onClick={() => copy("outreach", `Subject: ${outreachRes.subject}\n\n${outreachRes.body}`)}>
                        {copiedKey === "outreach" ? "Copied Email ✓" : "Copy Outreach Email"}
                      </Button>
                    </BlockStack>
                  </InlineGrid>
                )}

                {selectedTab === 3 && (
                  <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">Answer-First Comparison Page (X vs Y)</Text>
                      <InlineGrid columns={2} gap="200">
                        <TextField label="Your Brand" value={cmpBrand} onChange={setCmpBrand} autoComplete="off" />
                        <TextField label="Competitor" value={cmpComp} onChange={setCmpComp} autoComplete="off" />
                      </InlineGrid>
                      <TextField label="Category" value={cmpCat} onChange={setCmpCat} autoComplete="off" />
                      <InlineGrid columns={2} gap="200">
                        <TextField label="Your Price" value={cmpBp} onChange={setCmpBp} autoComplete="off" />
                        <TextField label="Competitor Price" value={cmpCp} onChange={setCmpCp} autoComplete="off" />
                      </InlineGrid>
                      <TextField label="Your Brand Best For" value={cmpBest} onChange={setCmpBest} autoComplete="off" />
                      <TextField label="Honest Trade-off" value={cmpCon} onChange={setCmpCon} autoComplete="off" />
                      <TextField label="Competitor Best For" value={cmpCompBest} onChange={setCmpCompBest} autoComplete="off" />
                    </BlockStack>
                    <BlockStack gap="300">
                      <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                        <pre style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap", maxHeight: 360, overflowY: "auto" }}>{compRes.markdown}</pre>
                      </Box>
                      <Button variant="primary" onClick={() => copy("comp", compRes.markdown)}>
                        {copiedKey === "comp" ? "Copied Markdown ✓" : "Copy Comparison Page Markdown"}
                      </Button>
                    </BlockStack>
                  </InlineGrid>
                )}

                {selectedTab === 4 && (
                  <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">ChatGPT Business Hub Profile Pack</Text>
                      <InlineGrid columns={2} gap="200">
                        <TextField label="Brand Name" value={bpBrand} onChange={setBpBrand} autoComplete="off" />
                        <TextField label="Domain" value={bpDomain} onChange={setBpDomain} autoComplete="off" />
                      </InlineGrid>
                      <TextField label="Category" value={bpCat} onChange={setBpCat} autoComplete="off" />
                      <InlineGrid columns={2} gap="200">
                        <TextField label="Target Region" value={bpRegion} onChange={setBpRegion} autoComplete="off" />
                        <TextField label="Price Range" value={bpPrice} onChange={setBpPrice} autoComplete="off" />
                      </InlineGrid>
                      <TextField label="Return Window (days)" type="number" value={bpDays} onChange={setBpDays} autoComplete="off" />
                      <TextField label="Key Differentiator" value={bpDiff} onChange={setBpDiff} autoComplete="off" />
                    </BlockStack>
                    <BlockStack gap="300">
                      <Box background="bg-surface-secondary" padding="300" borderRadius="200">
                        <pre style={{ margin: 0, fontSize: 12, whiteSpace: "pre-wrap" }}>{profileRes.profileBio}</pre>
                      </Box>
                      <Button variant="primary" onClick={() => copy("bio", profileRes.profileBio)}>
                        {copiedKey === "bio" ? "Copied Profile Bio ✓" : "Copy Profile Bio"}
                      </Button>
                      <Text as="h3" variant="headingSm">Pre-Claim Technical Checklist</Text>
                      {profileRes.preflightChecks.map((c) => (
                        <Text as="p" variant="bodySm" key={c}>• {c}</Text>
                      ))}
                    </BlockStack>
                  </InlineGrid>
                )}

                {selectedTab === 5 && (
                  <InlineGrid columns={{ xs: 1, md: 2 }} gap="400">
                    <BlockStack gap="300">
                      <Text as="h2" variant="headingMd">40-Point Pre-Publish Content QA</Text>
                      <InlineGrid columns={2} gap="200">
                        <TextField label="Brand Name" value={qaBrand} onChange={setQaBrand} autoComplete="off" />
                        <TextField label="Target Keyword" value={qaKw} onChange={setQaKw} autoComplete="off" />
                      </InlineGrid>
                      <TextField label="Draft Content" multiline={8} value={qaText} onChange={setQaText} autoComplete="off" />
                    </BlockStack>
                    <BlockStack gap="300">
                      <InlineStack align="space-between" blockAlign="center">
                        <Text as="h2" variant="headingMd">Score: {qaRes.total} / {qaRes.maxTotal}</Text>
                        <Badge tone={qaRes.verdict === "PASS" ? "success" : qaRes.verdict === "NEEDS_POLISH" ? "warning" : "critical"}>
                          {qaRes.verdict}
                        </Badge>
                      </InlineStack>
                      <BlockStack gap="200">
                        {qaRes.checks.map((c) => (
                          <Box key={c.name} background="bg-surface-secondary" padding="200" borderRadius="200">
                            <InlineStack align="space-between">
                              <Text as="span" variant="bodySm" fontWeight="bold">{c.name}</Text>
                              <Text as="span" variant="bodySm" fontWeight="bold">{c.score}/{c.max}</Text>
                            </InlineStack>
                            <Text as="p" variant="bodySm" tone="subdued">{c.tip}</Text>
                          </Box>
                        ))}
                      </BlockStack>
                    </BlockStack>
                  </InlineGrid>
                )}
              </Box>
            </Tabs>
          </Card>
        </Layout.Section>
      </Layout>
    </Page>
  );
}
