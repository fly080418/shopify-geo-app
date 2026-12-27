import { siteUrl } from "../services/site-url";
import { createHash } from "node:crypto";
import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

export interface StoreCrawlReadiness {
  crawledOk: boolean;
  technicalScore: number; // 0-100 vs Baseline 56 / Top Stores 90
  baselineScore: number;
  topStoresScore: number;
  isShopify: boolean;
  hasJsonLd: boolean;
  jsonLdTypes: string[];
  hasNoJsPriceSignal: boolean;
  hasAgentDiscovery: boolean;
  robotsChecked: boolean;
  blockedBots: string[];
  allowedBots: string[];
  pageTitle: string;
  suggestedKeyword: string;
  findings: Array<{ label: string; status: "pass" | "warn" | "fail"; effort: "low effort" | "medium effort" | "ok"; detail: string }>;
}

const PRIVATE_IP_PATTERNS = [
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, // CGNAT 100.64.0.0/10
  /^198\.1[89]\./, // Benchmark 198.18.0.0/15
  /^::1$/,
  /^::$/,
  /^fc/i,
  /^fd/i,
  /^fe80:/i,
];

function isPublicIp(ip: string): boolean {
  if (!ip) return false;
  const normalized = ip.trim().toLowerCase();
  if (normalized.startsWith("::ffff:")) {
    return isPublicIp(normalized.slice(7));
  }
  return !PRIVATE_IP_PATTERNS.some((re) => re.test(normalized));
}

async function isSafePublicHost(hostname: string): Promise<boolean> {
  const h = hostname.trim().toLowerCase();
  if (!h || h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || isIP(h) !== 0) {
    return false;
  }
  try {
    const records = await lookup(h, { all: true });
    if (!records || records.length === 0) return false;
    return records.every((r) => isPublicIp(r.address));
  } catch {
    return false;
  }
}

async function fetchTextLimited(
  initialUrl: string,
  timeoutMs = 4500,
  maxBytes = 350_000,
  maxRedirects = 3
): Promise<{ ok: boolean; status: number; text: string }> {
  const appBaseUrl = siteUrl();
  const ua = `RankPulseBot/1.0 (+${appBaseUrl}/check)`;
  let currentUrl = initialUrl;

  try {
    for (let hop = 0; hop <= maxRedirects; hop++) {
      let parsed: URL;
      try {
        parsed = new URL(currentUrl);
      } catch {
        return { ok: false, status: 0, text: "" };
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        return { ok: false, status: 0, text: "" };
      }
      if (!(await isSafePublicHost(parsed.hostname))) {
        return { ok: false, status: 0, text: "" };
      }

      const res = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": ua,
          Accept: "text/html,text/plain;q=0.9,*/*;q=0.8",
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        res.body?.cancel().catch(() => {});
        if (!location || hop === maxRedirects) {
          return { ok: false, status: res.status, text: "" };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!res.ok) return { ok: false, status: res.status, text: "" };
      const reader = res.body?.getReader();
      if (!reader) {
        const txt = await res.text();
        return { ok: true, status: res.status, text: txt.slice(0, maxBytes) };
      }
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (total < maxBytes) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        chunks.push(value);
        total += value.byteLength;
      }
      reader.cancel().catch(() => {});
      const merged = Buffer.concat(chunks).toString("utf8").slice(0, maxBytes);
      return { ok: true, status: res.status, text: merged };
    }
    return { ok: false, status: 0, text: "" };
  } catch {
    return { ok: false, status: 0, text: "" };
  }
}

function parseBlockedAiBots(robotsTxt: string): { blocked: string[]; allowed: string[] } {
  const bots = ["GPTBot", "PerplexityBot", "ClaudeBot", "CCBot"];
  const lines = robotsTxt.split(/\r?\n/).map((l) => l.replace(/#.*$/, "").trim());
  const blocked: string[] = [];
  const allowed: string[] = [];

  for (const bot of bots) {
    const botLower = bot.toLowerCase();
    let inTargetBlock = false;
    let inWildcardBlock = false;
    let specificDisallowRoot = false;
    let specificAllowRoot = false;
    let wildcardDisallowRoot = false;

    for (const line of lines) {
      if (!line) continue;
      const uaMatch = line.match(/^user-agent:\s*(.+)$/i);
      if (uaMatch) {
        const ua = uaMatch[1].trim().toLowerCase();
        inTargetBlock = ua === botLower;
        inWildcardBlock = ua === "*";
        continue;
      }
      const disallowMatch = line.match(/^disallow:\s*(.*)$/i);
      if (disallowMatch) {
        const path = disallowMatch[1].trim();
        if (path === "/") {
          if (inTargetBlock) specificDisallowRoot = true;
          if (inWildcardBlock) wildcardDisallowRoot = true;
        }
      }
      const allowMatch = line.match(/^allow:\s*(.*)$/i);
      if (allowMatch && allowMatch[1].trim() === "/" && inTargetBlock) {
        specificAllowRoot = true;
      }
    }

    const isBlocked = specificDisallowRoot || (!specificAllowRoot && wildcardDisallowRoot);
    if (isBlocked) blocked.push(bot);
    else allowed.push(bot);
  }
  return { blocked, allowed };
}

function resolveFirstProductUrl(html: string, origin: string, cleanHost: string): string | null {
  const matches = [...html.matchAll(/href=["']([^"']+)["']/gi)];
  for (const m of matches) {
    const raw = (m[1] || "").trim();
    if (!raw || !/\/products\//i.test(raw)) continue;
    try {
      const u = new URL(raw, origin);
      if (u.protocol !== "https:" && u.protocol !== "http:") continue;
      if (u.hostname.toLowerCase() !== cleanHost) continue;
      u.hash = "";
      return u.toString();
    } catch {
      continue;
    }
  }
  return null;
}

const SPEC_KEYS = ["material", "size", "color", "sku", "brand"] as const;

/**
 * Walk parsed JSON-LD blocks and collect spec keys that exist on real Product nodes.
 * Returns productNodes so callers can tell "no Product schema at all" (fall back to regex)
 * apart from "Product schema present but thin" (accurate warn).
 */
export function collectProductSpecKeys(blocks: string[]): { keys: Set<string>; productNodes: number } {
  const keys = new Set<string>();
  let productNodes = 0;
  const visit = (node: unknown, depth: number) => {
    if (depth > 8 || node == null) return;
    if (Array.isArray(node)) {
      for (const child of node) visit(child, depth + 1);
      return;
    }
    if (typeof node !== "object") return;
    const obj = node as Record<string, unknown>;
    const type = obj["@type"];
    const types = Array.isArray(type) ? type : [type];
    if (types.some((t) => typeof t === "string" && /^product$/i.test(t))) {
      productNodes++;
      for (const key of SPEC_KEYS) {
        const value = obj[key];
        const present =
          typeof value === "string"
            ? value.trim().length > 0
            : value != null && typeof value !== "boolean";
        if (present) keys.add(key);
      }
    }
    for (const value of Object.values(obj)) visit(value, depth + 1);
  };
  for (const raw of blocks) {
    try {
      visit(JSON.parse(raw.trim()), 0);
    } catch {
      // Ignore malformed JSON-LD blocks; raw text fallback still covers them.
    }
  }
  return { keys, productNodes };
}

/**
 * A stale policy year only matters when it is close to policy/offer wording.
 * Avoids false positives such as "family-owned since 2023" on a policy page.
 */
export function findStalePolicyYear(text: string): string | null {
  const re = /\b(202[0-5])\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const year = m[1];
    const before = text.slice(Math.max(0, m.index - 45), m.index).toLowerCase();
    const after = text.slice(m.index + m[0].length, m.index + m[0].length + 28).toLowerCase();
    const deadlineBefore = /(until|till|through|thru|before|by|expires?|expiring|valid|extended?|holiday|effective|deadline|ends?)\b/.test(before);
    const policyHeadingAfter = /^\s*(return|refund|shipping|holiday|policy|window)/.test(after);
    if (deadlineBefore || policyHeadingAfter) return year;
  }
  return null;
}

function deriveKeywordFromHtml(domain: string, title: string, metaDesc: string): string {  const brandRoot = domain.replace(/^www\./, "").split(".")[0].toLowerCase();
  const raw = `${title} ${metaDesc}`
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, "")
    .replace(/&#39;/g, "'")
    .replace(/[|–—·:•]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const stopWords = new Set([
    brandRoot,
    "official",
    "site",
    "store",
    "shop",
    "online",
    "welcome",
    "home",
    "free",
    "shipping",
    "the",
    "and",
    "for",
    "with",
    "your",
    "our",
    "from",
    "com",
  ]);
  const tokens = raw
    .split(" ")
    .map((w) => w.replace(/[^a-zA-Z0-9-]/g, ""))
    .filter((w) => w.length >= 3 && !stopWords.has(w.toLowerCase()));

  const unique: string[] = [];
  for (const t of tokens) {
    const low = t.toLowerCase();
    if (!unique.some((u) => u.toLowerCase() === low)) unique.push(t);
    if (unique.length >= 4) break;
  }
  if (unique.length >= 2) {
    return `best ${unique.join(" ").toLowerCase()}`.slice(0, 75);
  }
  return `best ${brandRoot} products online`.slice(0, 75);
}

/**
 * Fetch the public refund / shipping policy texts for a storefront domain.
 * Used by the admin-side Knowledge Base audit to compare published facts against policy pages.
 */
export async function fetchPolicyTexts(
  domain: string
): Promise<{ refund: string; shipping: string }> {
  const cleanHost = domain
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
  if (!cleanHost || !(await isSafePublicHost(cleanHost))) return { refund: "", shipping: "" };
  const origin = `https://${cleanHost}`;
  const [refundRes, shippingRes] = await Promise.all([
    fetchTextLimited(`${origin}/policies/refund-policy`, 3500, 80_000),
    fetchTextLimited(`${origin}/policies/shipping-policy`, 3500, 80_000),
  ]);
  return {
    refund: refundRes.ok ? refundRes.text : "",
    shipping: shippingRes.ok ? shippingRes.text : "",
  };
}

export async function crawlStoreAiReadiness(domain: string): Promise<StoreCrawlReadiness> {
  const cleanHost = domain.replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
  const fallback: StoreCrawlReadiness = {
    crawledOk: false,
    technicalScore: 45,
    baselineScore: 56,
    topStoresScore: 90,
    isShopify: cleanHost.endsWith(".myshopify.com"),
    hasJsonLd: false,
    jsonLdTypes: [],
    hasNoJsPriceSignal: false,
    hasAgentDiscovery: false,
    robotsChecked: false,
    blockedBots: [],
    allowedBots: ["GPTBot", "PerplexityBot", "ClaudeBot", "CCBot"],
    pageTitle: "",
    suggestedKeyword: `best ${cleanHost.replace(/^www\./, "").split(".")[0]} products`,
    findings: [
      {
        label: "Direct Store Crawl",
        status: "warn",
        effort: "low effort",
        detail: "Storefront blocked or timed out on direct HTML fetch; relying on live AI observation.",
      },
    ],
  };

  if (!(await isSafePublicHost(cleanHost))) {
    return fallback;
  }

  const origin = `https://${cleanHost}`;
  const [homeRes, robotsRes, agentRes, refundRes, shippingRes] = await Promise.all([
    fetchTextLimited(origin, 4500, 350_000),
    fetchTextLimited(`${origin}/robots.txt`, 3500, 40_000),
    // Shopify serves /agents.md natively on every store (and /llms.txt mirrors it since May 2026).
    fetchTextLimited(`${origin}/agents.md`, 3500, 40_000),
    fetchTextLimited(`${origin}/policies/refund-policy`, 3000, 60_000),
    fetchTextLimited(`${origin}/policies/shipping-policy`, 3000, 60_000),
  ]);

  if (!homeRes.ok && !robotsRes.ok) {
    return fallback;
  }

  const html = homeRes.text || "";
  const isShopify =
    cleanHost.endsWith(".myshopify.com") ||
    /cdn\.shopify\.com|Shopify\.theme|shopify-section/i.test(html);

  const titleMatch = html.match(/<title[^>]*>([^<]{2,140})<\/title>/i);
  const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : "";
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{5,220})["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']{5,220})["'][^>]+name=["']description["']/i);
  const metaDesc = descMatch ? descMatch[1].trim() : "";

  // 解析 JSON-LD 类型与商品规格事实（size / color / material / sku / brand）
  const jsonLdBlocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const jsonLdTypesSet = new Set<string>();
  const allJsonLdText = jsonLdBlocks.slice(0, 10).map((m) => m[1] || "").join("\n");
  for (const m of jsonLdBlocks.slice(0, 10)) {
    const body = m[1] || "";
    const typeMatches = [...body.matchAll(/"@type"\s*:\s*"([A-Za-z0-9_]+)"/g)];
    for (const tm of typeMatches) {
      if (tm[1]) jsonLdTypesSet.add(tm[1]);
    }
  }
  const jsonLdTypes = Array.from(jsonLdTypesSet).slice(0, 6);
  const hasJsonLd = jsonLdBlocks.length > 0;

  // Product JSON-LD only lives on product pages; crawl the first one found on the homepage so
  // Product Spec Facts doesn't falsely warn just because the homepage has no Product schema.
  const productUrl = resolveFirstProductUrl(html, origin, cleanHost);
  const productPageBlocks: string[] = [];
  if (productUrl) {
    const productRes = await fetchTextLimited(productUrl, 4500, 250_000, 1);
    if (productRes.ok) {
      const productBlocks = [
        ...productRes.text.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi),
      ];
      for (const m of productBlocks.slice(0, 10)) productPageBlocks.push(m[1] || "");
    }
  }
  const homepageBlocks = jsonLdBlocks.slice(0, 10).map((m) => m[1] || "");
  const specSourceText = `${allJsonLdText}\n${productPageBlocks.join("\n")}`;

  // B. 商品规格事实完整性检测（防 AI 瞎编拉高退货率）
  // 先按真正的 Product JSON-LD 节点取字段；只有完全解析不到 Product 节点时才退回正则兜底。
  const specFields = ["material", "size", "color", "sku", "brand"] as const;
  const parsedSpecNodes = collectProductSpecKeys([...homepageBlocks, ...productPageBlocks]);
  const presentSpecs = specFields.filter((f) =>
    parsedSpecNodes.productNodes > 0
      ? parsedSpecNodes.keys.has(f)
      : new RegExp(`"${f}"\\s*:`, "i").test(specSourceText)
  );
  const missingSpecs = specFields.filter((f) => !presentSpecs.includes(f));

  // A. 政策事实核验（退货 / 发货政策 + 过期年份检测）
  const hasRefundPolicy = refundRes.ok && refundRes.text.length > 300;
  const hasShippingPolicy = shippingRes.ok && shippingRes.text.length > 300;
  const hasTaxDutyClarity =
    hasShippingPolicy &&
    /\b(?:ddp|delivered\s+duty\s+paid|taxes?\s*(?:&|and)\s*duties?\s+included|duties?\s+included|taxes?\s+included|tax[- ]inclusive)\b/i.test(
      shippingRes.text
    );
  const policyText = `${refundRes.text || ""}\n${shippingRes.text || ""}`;
  const staleYearMatch = findStalePolicyYear(policyText);
  const returnDaysMatch = (refundRes.text || "").match(/\b(\d{1,3})\s*(?:-\s*day|days?)\b/i);

  // 无 JS Raw HTML 价格可读性检测
  const hasNoJsPriceSignal =
    /"price"\s*:\s*["']?\d+(?:\.\d{1,2})?["']?/i.test(html) ||
    /(?:\$|£|€|USD|EUR|GBP)\s?\d{1,4}(?:[.,]\d{2})/.test(html);

  const externalScriptCount = (html.match(/<script\b[^>]*\bsrc\s*=/gi) || []).length;

  const hasAgentDiscovery =
    agentRes.ok && agentRes.text.trim().length > 30 && !/<html/i.test(agentRes.text.slice(0, 200));

  const robotsChecked = robotsRes.ok;
  const botStatus = robotsChecked
    ? parseBlockedAiBots(robotsRes.text)
    : { blocked: [], allowed: ["GPTBot", "PerplexityBot", "ClaudeBot", "CCBot"] };

  // 计算 0-100 技术就绪分（对标 Baseline 56 / Top Stores 90）
  let score = 20;
  if (homeRes.ok) score += 15;
  if (botStatus.blocked.length === 0) score += 20;
  else if (botStatus.blocked.length <= 1) score += 10;
  if (hasJsonLd) score += 20;
  if (hasNoJsPriceSignal) score += 15;
  if (hasAgentDiscovery) score += 10;
  score = Math.max(15, Math.min(100, score));

  const findings: StoreCrawlReadiness["findings"] = [
    {
      label: "AI Crawler Access (robots.txt)",
      status: botStatus.blocked.length === 0 ? "pass" : "fail",
      effort: botStatus.blocked.length === 0 ? "ok" : "low effort",
      detail:
        botStatus.blocked.length === 0
          ? `GPTBot, PerplexityBot, ClaudeBot & CCBot are allowed.`
          : `Blocked in robots.txt: ${botStatus.blocked.join(", ")}. AI engines cannot index your catalog.`,
    },
    {
      label: "Structured Data (JSON-LD)",
      status: !hasJsonLd ? "fail" : parsedSpecNodes.productNodes > 1 ? "warn" : "pass",
      effort: !hasJsonLd || parsedSpecNodes.productNodes > 1 ? "low effort" : "ok",
      detail: !hasJsonLd
        ? "No JSON-LD structured data detected in raw HTML. AI engines must guess your product facts."
        : parsedSpecNodes.productNodes > 1
          ? `Duplicate Product JSON-LD detected (${parsedSpecNodes.productNodes} Product nodes across ${jsonLdBlocks.length} blocks). Conflicting theme and SEO app schema can trigger Search Console errors and confuse AI crawlers.`
          : `Detected ${jsonLdBlocks.length} JSON-LD block(s): ${jsonLdTypes.join(", ") || "Schema"}.`,
    },
    {
      label: "No-JS Price Readability",
      status: hasNoJsPriceSignal ? "pass" : "warn",
      effort: hasNoJsPriceSignal ? "ok" : "medium effort",
      detail: hasNoJsPriceSignal
        ? "Price signals are visible in raw server-rendered HTML without running JavaScript."
        : "No clear price markup found in raw HTML. Most AI crawlers do not execute client-side JS.",
    },
    {
      label: "Policy Facts (Return & Shipping)",
      status: hasRefundPolicy && hasShippingPolicy && !staleYearMatch ? "pass" : hasRefundPolicy || hasShippingPolicy ? "warn" : "fail",
      effort: hasRefundPolicy && hasShippingPolicy && !staleYearMatch ? "ok" : "low effort",
      detail:
        hasRefundPolicy && hasShippingPolicy
          ? staleYearMatch
            ? `Policies found (${returnDaysMatch ? `${returnDaysMatch[1]}-day return window detected` : "return & shipping active"}), but contains outdated year reference (${staleYearMatch}) — risk of AI quoting expired holiday/return terms.`
            : `Both /policies/refund-policy (${returnDaysMatch ? `${returnDaysMatch[1]}-day window` : "active"}) & /policies/shipping-policy are readable by AI.`
          : `Missing standard Shopify policy endpoints (${[!hasRefundPolicy && "/policies/refund-policy", !hasShippingPolicy && "/policies/shipping-policy"].filter(Boolean).join(", ")}). AI may hallucinate your return/shipping rules.`,
    },
    {
      label: "Product Spec Facts (Return-Risk Check)",
      status: presentSpecs.length >= 3 ? "pass" : "warn",
      effort: presentSpecs.length >= 3 ? "ok" : "medium effort",
      detail:
        presentSpecs.length >= 3
          ? `Structured product attributes found (${presentSpecs.join(", ")}), lowering AI misdescription & return risk.`
          : `Thin structured specs in JSON-LD (missing: ${missingSpecs.join(", ")}). Thin PDP facts increase AI misdescription & return rates.`,
    },
    {
      label: "Agent Discovery File (/agents.md)",
      status: hasAgentDiscovery ? "pass" : "warn",
      effort: hasAgentDiscovery ? "ok" : "low effort",
      detail: hasAgentDiscovery
        ? "Active /agents.md detected. Shopify serves this agent-facing store description natively (and /llms.txt mirrors it)."
        : "No readable /agents.md found. Shopify stores serve one automatically; custom storefronts should publish an agent-facing store description.",
    },
    {
      label: "Conversion Leak & Script Bloat Check",
      status: externalScriptCount < 18 && hasShippingPolicy ? "pass" : "warn",
      effort: externalScriptCount < 18 && hasShippingPolicy ? "ok" : "medium effort",
      detail:
        externalScriptCount < 18 && hasShippingPolicy
          ? `Lightweight storefront (${externalScriptCount} external JS scripts) with visible shipping policy.`
          : `Detected ${externalScriptCount} external JS scripts${!hasShippingPolicy ? " & missing shipping/tax policy page" : ""} — heavy storefront scripts and surprise checkout fees are top causes of zero-sale ad drop-offs.`,
    },
    {
      label: "Tax & Duties Clarity (DDP Check)",
      status: hasTaxDutyClarity ? "pass" : "warn",
      effort: hasTaxDutyClarity ? "ok" : "low effort",
      detail: hasTaxDutyClarity
        ? "Shipping policy clearly states taxes/duties terms (DDP/tax-inclusive), reducing surprise checkout abandonment."
        : "No clear 'Taxes & Duties Included' (DDP) wording found in /policies/shipping-policy. Surprise taxes at checkout are a top cause of cart abandonment.",
    },
    (() => {
      const snippet = `${metaDesc} ${html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 400)}`.slice(0, 220);
      const hasDefPattern = /\b(is a|is an|are|designed for|built for|made for|made of|crafted from|helps you|for [a-z]+|used for|provides|includes)\b/i.test(snippet) || /(是一款|是一种|专为|适用于|采用|材质|用于)/.test(snippet);
      return {
        label: "Definition Opening (Cross-Encoder Signal)",
        status: hasDefPattern && snippet.length >= 60 ? "pass" as const : "warn" as const,
        effort: hasDefPattern && snippet.length >= 60 ? "ok" as const : "low effort" as const,
        detail: hasDefPattern && snippet.length >= 60
          ? "Opening text contains clear entity/use-case wording that AI cross-encoders can extract cleanly."
          : "Opening copy lacks a clear entity/use-case sentence (first ~200 chars). Replace pure slogans with a direct 'what it is + who it is for' summary.",
      };
    })(),
    (() => {
      const anchorCount = (html.match(/<a[^>]+href=["']#[a-zA-Z0-9_-]+["']/gi) || []).length;
      const hasTocNav = /<nav[^>]*aria-label=["'][^"']*(toc|table of contents|contents)[^"']*["']/i.test(html) || anchorCount >= 2;
      return {
        label: "TOC Anchor Navigation",
        status: hasTocNav ? "pass" as const : "warn" as const,
        effort: hasTocNav ? "ok" as const : "low effort" as const,
        detail: hasTocNav
          ? `Detected in-page anchor navigation (${anchorCount} anchor link(s)), helping AI jump to specs and FAQ sections.`
          : "No in-page #anchor TOC detected. Adding jump links for specs, sizing, shipping, and FAQ improves chunk retrieval on long pages.",
      };
    })(),
    (() => {
      const hasDateModified = /"dateModified"\s*:\s*"20\d{2}/i.test(html) || /article:modified_time/i.test(html) || /\bupdated\s+(on|in)?\s*202[5-9]\b/i.test(html) || /\b202[6-9]\b/.test(html);
      return {
        label: "Freshness Timestamp (dateModified)",
        status: hasDateModified ? "pass" as const : "warn" as const,
        effort: hasDateModified ? "ok" as const : "low effort" as const,
        detail: hasDateModified
          ? "Detected freshness signal (dateModified / modified_time / current year reference) in HTML or JSON-LD."
          : "No dateModified or visible current-year freshness marker found. Add dateModified in JSON-LD to avoid AI treating pages as stale.",
      };
    })(),
    (() => {
      const rawLower = html.toLowerCase();
      const fanoutTerms = ["size", "shipping", "return", "warranty", "material"];
      const matched = fanoutTerms.filter((t) => new RegExp(`\\b${t}\\b`, "i").test(rawLower));
      const missing = fanoutTerms.filter((t) => !matched.includes(t));
      return {
        label: "Query Fan-out Attribute Coverage",
        status: missing.length <= 1 ? "pass" as const : "warn" as const,
        effort: missing.length <= 1 ? "ok" as const : "medium effort" as const,
        detail: missing.length === 0
          ? "Raw HTML covers all core buyer follow-up terms (size, shipping, return, warranty, material)."
          : `Missing buyer follow-up attribute term(s) in raw HTML: ${missing.join(", ")} (matched: ${matched.join(", ") || "none"}).`,
      };
    })(),
  ];

  return {
    crawledOk: homeRes.ok,
    technicalScore: score,
    baselineScore: 56,
    topStoresScore: 90,
    isShopify,
    hasJsonLd,
    jsonLdTypes,
    hasNoJsPriceSignal,
    hasAgentDiscovery,
    robotsChecked,
    blockedBots: botStatus.blocked,
    allowedBots: botStatus.allowed,
    pageTitle,
    suggestedKeyword: deriveKeywordFromHtml(cleanHost, pageTitle, metaDesc),
    findings,
  };
}

let lastUnknownIpWarnAt = 0;

function stripPortIfNeeded(raw: string): string {
  const s = raw.trim();
  if (isIP(s) !== 0) return s;
  // 处理 IPv4:port（如 1.2.3.4:5678）或 [IPv6]:port
  const ipv4Port = s.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4Port && isIP(ipv4Port[1]) !== 0) return ipv4Port[1];
  const ipv6Bracket = s.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (ipv6Bracket && isIP(ipv6Bracket[1]) !== 0) return ipv6Bracket[1];
  return "";
}

export function getTrustedClientIp(request: Request): string {
  // Cloud Run 直连 (*.run.app) 会将真实客户端 IP 追加到 X-Forwarded-For 最右端
  const xff = request.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const candidate = stripPortIfNeeded(parts[parts.length - 1] || "");
    if (candidate) return candidate;
  }
  const realIp = stripPortIfNeeded(request.headers.get("x-real-ip") || "");
  if (realIp) return realIp;
  const now = Date.now();
  if (now - lastUnknownIpWarnAt > 60_000) {
    lastUnknownIpWarnAt = now;
    console.warn("[/check] Could not extract valid client IP from headers; falling back to 'unknown' bucket");
  }
  return "unknown";
}

export function hashIpForDay(ip: string, today: string): string {
  const salt = process.env.PUBLIC_CHECK_IP_SALT || process.env.SHOPIFY_API_SECRET;
  if (!salt || salt.trim().length < 8) {
    throw new Error("Missing PUBLIC_CHECK_IP_SALT or SHOPIFY_API_SECRET for IP hashing.");
  }
  return createHash("sha256").update(`${today}:${ip}:${salt}`).digest("hex").slice(0, 24);
}
