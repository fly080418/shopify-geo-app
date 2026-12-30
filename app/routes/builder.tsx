import { randomBytes } from "node:crypto";
import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, Link, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import prisma from "../db.server";
import { getTrustedClientIp } from "../services/check.server";
import {
  agencyApiKeyHash,
  configuredAdminSecret,
  readCookie,
  safeEqualText,
  sha256Hex,
} from "../services/auth-tokens.server";
import { authLoginLimiter } from "../services/rate-limit.server";
import { privatePageHeaders } from "../services/security-headers.server";
import { checkLiveAiRank, type CitationEngine } from "../services/llm-optimizer.server";

export const meta: MetaFunction = () => [
  { title: "RankPulse Store Builder — Protected Workspace" },
  { name: "robots", content: "noindex, nofollow" },
];

function builderAdminToken(secret: string): string {
  return sha256Hex(`rp-builder-admin:${secret}`);
}

async function resolveBuilderAuth(request: Request) {
  const token = readCookie(request.headers.get("cookie"), "rp_builder_token");
  if (!token) return null;

  const adminSecret = configuredAdminSecret();
  if (adminSecret && safeEqualText(token, builderAdminToken(adminSecret))) {
    return {
      isSuperAdmin: true,
      account: { id: "super-admin", name: "Super Admin", tier: "ADMIN" },
    };
  }

  const acc = await prisma.agencyAccount
    .findUnique({ where: { apiKey: token } })
    .catch(() => null);
  if (acc) {
    return {
      isSuperAdmin: false,
      account: { id: acc.id, name: acc.name, tier: acc.tier || "BUILDER" },
    };
  }
  return null;
}

function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

interface BuilderProduct {
  sku: string;
  name: string;
  category: string;
  summary: string;
  fobPriceUsd: string;
  moq: string;
  leadTimeDays: string;
  specs: Array<{ label: string; value: string }>;
}

function buildDeployableBundle(input: {
  brandName: string;
  shortName: string;
  domain: string;
  email: string;
  whatsapp: string;
  location: string;
  primaryColor: string;
  heroTitle: string;
  heroSubtitle: string;
  certifications: string[];
  tradeTerms: string;
  returnWindowDays: number;
  products: BuilderProduct[];
}) {
  const domain = input.domain.replace(/\/$/, "");
  const today = new Date().toISOString().slice(0, 10);
  const color = /^#[0-9a-fA-F]{6}$/.test(input.primaryColor) ? input.primaryColor : "#1D4ED8";

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        name: input.brandName,
        url: domain,
        email: input.email,
        address: { "@type": "PostalAddress", addressLocality: input.location },
        hasMerchantReturnPolicy: {
          "@type": "MerchantReturnPolicy",
          applicableCountry: ["US", "DE", "GB", "FR"],
          returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
          merchantReturnDays: input.returnWindowDays,
          returnMethod: "https://schema.org/ReturnByMail",
        },
      },
      ...input.products.map((p) => ({
        "@type": "Product",
        sku: p.sku,
        name: p.name,
        category: p.category,
        description: p.summary,
        brand: { "@type": "Brand", name: input.shortName },
        offers: {
          "@type": "Offer",
          priceCurrency: "USD",
          availability: "https://schema.org/InStock",
          url: `${domain}/#product-${p.sku}`,
        },
      })),
    ],
  };

  const productCardsHtml = input.products
    .map(
      (p) => `
      <article id="product-${escapeHtml(p.sku)}" class="card">
        <div class="head"><span class="sku">${escapeHtml(p.sku)}</span><span class="cat">${escapeHtml(p.category)}</span></div>
        <h3>${escapeHtml(p.name)}</h3>
        <p class="desc">${escapeHtml(p.summary)}</p>
        <div class="meta">
          <div><small>FOB Price</small><strong>${escapeHtml(p.fobPriceUsd)}</strong></div>
          <div><small>MOQ</small><strong>${escapeHtml(p.moq)}</strong></div>
          <div><small>Lead Time</small><strong>${escapeHtml(p.leadTimeDays)}</strong></div>
        </div>
        <table class="specs"><tbody>
          ${p.specs.map((r) => `<tr><th>${escapeHtml(r.label)}</th><td>${escapeHtml(r.value)}</td></tr>`).join("")}
        </tbody></table>
      </article>`
    )
    .join("\n");

  const indexHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.shortName)} — ${escapeHtml(input.heroTitle)}</title>
  <meta name="description" content="${escapeHtml(input.heroSubtitle)}" />
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
  <style>
    *{box-sizing:border-box}body{margin:0;font-family:Inter,system-ui,-apple-system,sans-serif;color:#0f172a;background:#fff}
    .wrap{max-width:1120px;margin:0 auto;padding:0 20px}
    header{position:sticky;top:0;background:rgba(255,255,255,.94);border-bottom:1px solid #e2e8f0;padding:14px 0}
    .nav{display:flex;justify-content:space-between;align-items:center;gap:16px}
    .brand{font-weight:800;font-size:18px;color:#0f172a;text-decoration:none}
    .btn{display:inline-block;padding:10px 18px;border-radius:10px;background:${color};color:#fff;font-weight:700;font-size:14px;text-decoration:none;border:none;cursor:pointer}
    .hero{background:linear-gradient(135deg,#0f172a,#1e293b);color:#f8fafc;padding:64px 0}
    .hero h1{margin:0 0 14px;font-size:clamp(28px,4vw,44px);line-height:1.15;max-width:820px}
    .hero p{margin:0 0 22px;color:#cbd5e1;font-size:16px;line-height:1.65;max-width:720px}
    .sec{padding:52px 0}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px}
    .card{border:1px solid #e2e8f0;border-radius:16px;padding:22px;background:#fff;box-shadow:0 6px 20px rgba(15,23,42,.04)}
    .head{display:flex;justify-content:space-between;font-size:12px;font-weight:700;margin-bottom:8px}
    .sku{color:${color};background:#eff6ff;padding:3px 8px;border-radius:6px}.cat{color:#475569}
    .desc{font-size:13.5px;color:#475569;line-height:1.6}
    .meta{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;background:#f8fafc;padding:10px;border-radius:10px;margin:12px 0}
    .meta small{display:block;font-size:11px;color:#64748b}.meta strong{font-size:12.5px}
    .specs{width:100%;border-collapse:collapse;font-size:12.5px}.specs th,.specs td{text-align:left;padding:7px 6px;border-bottom:1px solid #f1f5f9}.specs th{color:#64748b;width:42%}
    .alt{background:#f8fafc;border-top:1px solid #e2e8f0;border-bottom:1px solid #e2e8f0}
    footer{border-top:1px solid #e2e8f0;padding:24px 0;font-size:13px;color:#64748b}
  </style>
</head>
<body>
  <header><div class="wrap nav"><a class="brand" href="#top">${escapeHtml(input.shortName)}</a><a class="btn" href="#quote">Request Quote →</a></div></header>
  <main id="top">
    <section class="hero"><div class="wrap">
      <div style="font-size:12px;font-weight:700;color:#6ee7b7;margin-bottom:10px">${escapeHtml(input.certifications.join(" · "))}</div>
      <h1>${escapeHtml(input.heroTitle)}</h1>
      <p>${escapeHtml(input.heroSubtitle)}</p>
      <a class="btn" href="#quote">Get 24h Factory Quote →</a>
    </div></section>
    <section id="products" class="sec wrap">
      <h2 style="margin:0 0 18px;font-size:26px">Products &amp; Plain-HTML Technical Specifications</h2>
      <div class="grid">${productCardsHtml}</div>
    </section>
    <section id="quote" class="sec alt"><div class="wrap">
      <h2 style="margin:0 0 10px;font-size:24px">Export Terms &amp; Direct Factory Inquiry</h2>
      <p class="desc"><strong>Trade Terms:</strong> ${escapeHtml(input.tradeTerms)} · <strong>Return / Defect Window:</strong> ${input.returnWindowDays} days</p>
      <p class="desc"><strong>Direct Email:</strong> <a href="mailto:${escapeHtml(input.email)}">${escapeHtml(input.email)}</a>${input.whatsapp ? ` · <strong>WhatsApp:</strong> ${escapeHtml(input.whatsapp)}` : ""} · <strong>Location:</strong> ${escapeHtml(input.location)}</p>
    </div></section>
  </main>
  <footer><div class="wrap">© ${new Date().getFullYear()} ${escapeHtml(input.brandName)} · <a href="/llms.txt">llms.txt</a> · <a href="/robots.txt">robots.txt</a></div></footer>
</body>
</html>`;

  const robotsTxt = `User-agent: *\nAllow: /\n\nUser-agent: OAI-SearchBot\nAllow: /\n\nUser-agent: GPTBot\nAllow: /\n\nUser-agent: PerplexityBot\nAllow: /\n\nUser-agent: ClaudeBot\nAllow: /\n\nSitemap: ${domain}/sitemap.xml\n`;
  const llmsTxt = `# ${input.brandName}\n> Official OEM/ODM Export Manufacturer\n\n- Website: ${domain}\n- Email: ${input.email}\n- Location: ${input.location}\n- Trade Terms: ${input.tradeTerms}\n- Products:\n${input.products.map((p) => `  - ${p.sku}: ${p.name} (${p.fobPriceUsd}, MOQ ${p.moq})`).join("\n")}\n`;
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${domain}/</loc><lastmod>${today}</lastmod><priority>1.0</priority></url>\n</urlset>\n`;
  const dockerfile = `FROM nginx:alpine\nCOPY . /usr/share/nginx/html\nRUN printf 'server {\\n  listen 8080;\\n  root /usr/share/nginx/html;\\n  index index.html;\\n  location / { try_files $uri $uri/ /index.html; }\\n}\\n' > /etc/nginx/conf.d/default.conf\nEXPOSE 8080\nCMD ["nginx", "-g", "daemon off;"]\n`;

  return { indexHtml, robotsTxt, llmsTxt, sitemapXml, dockerfile };
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const auth = await resolveBuilderAuth(request);
  if (!auth) {
    return json({ authorized: false as const }, { status: 401 });
  }

  const accounts = auth.isSuperAdmin
    ? await prisma.agencyAccount
        .findMany({
          where: { tier: "BUILDER" },
          orderBy: { createdAt: "desc" },
          select: { id: true, name: true, tier: true, createdAt: true },
        })
        .catch(() => [])
    : [];

  return json({
    authorized: true as const,
    isSuperAdmin: auth.isSuperAdmin,
    account: auth.account,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      tier: a.tier,
      createdAt: a.createdAt.toISOString(),
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
  const isHttps = new URL(request.url).protocol === "https:";

  if (intent === "login") {
    const ip = getTrustedClientIp(request);
    const limit = authLoginLimiter.consume(`builder-login:${ip}`, 10, 10 * 60 * 1000);
    if (!limit.allowed) {
      return json(
        { ok: false as const, error: "Too many login attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }

    const accessKey = String(fd.get("accessKey") || "").trim();
    const adminSecret = configuredAdminSecret();
    let cookieToken = "";

    if (adminSecret && safeEqualText(accessKey, adminSecret)) {
      cookieToken = builderAdminToken(adminSecret);
    } else if (accessKey.length >= 12) {
      const hashed = agencyApiKeyHash(accessKey);
      const found = await prisma.agencyAccount.findUnique({ where: { apiKey: hashed } }).catch(() => null);
      if (found) cookieToken = found.apiKey;
    }

    if (!cookieToken) {
      return json({ ok: false as const, error: "账号密钥无效，请核对后重试。" }, { status: 401 });
    }

    const cookie = `rp_builder_token=${encodeURIComponent(cookieToken)}; Path=/builder; HttpOnly; SameSite=Lax; Max-Age=604800${isHttps ? "; Secure" : ""}`;
    return json({ ok: true as const, intent: "login" as const }, { headers: { "Set-Cookie": cookie } });
  }

  if (intent === "logout") {
    const cookie = `rp_builder_token=; Path=/builder; HttpOnly; SameSite=Lax; Max-Age=0${isHttps ? "; Secure" : ""}`;
    return json({ ok: true as const, intent: "logout" as const }, { headers: { "Set-Cookie": cookie } });
  }

  // All remaining actions strictly require authenticated session
  const auth = await resolveBuilderAuth(request);
  if (!auth) {
    return json({ ok: false as const, error: "未登录，禁止访问此接口。" }, { status: 401 });
  }

  if (intent === "create_account") {
    if (!auth.isSuperAdmin) {
      return json({ ok: false as const, error: "仅管理员可创建建站账号。" }, { status: 403 });
    }
    const name = String(fd.get("accountName") || "").trim().slice(0, 60);
    if (!name) {
      return json({ ok: false as const, error: "请输入账号名称或客户备注。" }, { status: 400 });
    }
    const rawKey = `rpb_${randomBytes(18).toString("hex")}`;
    const apiKeyHash = agencyApiKeyHash(rawKey);
    await prisma.agencyAccount.create({
      data: {
        name,
        apiKey: apiKeyHash,
        tier: "BUILDER",
        maxStores: 10,
        shopsJson: "[]",
      },
    });
    return json({ ok: true as const, intent: "create_account" as const, createdName: name, createdKey: rawKey });
  }

  if (intent === "delete_account") {
    if (!auth.isSuperAdmin) {
      return json({ ok: false as const, error: "仅管理员可吊销账号。" }, { status: 403 });
    }
    const id = String(fd.get("accountId") || "").trim();
    if (id) {
      await prisma.agencyAccount.deleteMany({ where: { id, tier: "BUILDER" } }).catch(() => {});
    }
    return json({ ok: true as const, intent: "delete_account" as const });
  }

  if (intent === "generate") {
    const brandName = String(fd.get("brandName") || "").trim() || "Apex Export Co., Ltd.";
    const shortName = String(fd.get("shortName") || "").trim() || brandName;
    const domain = String(fd.get("domain") || "").trim() || "https://example-export.com";
    const email = String(fd.get("email") || "").trim() || "sales@example-export.com";
    const whatsapp = String(fd.get("whatsapp") || "").trim();
    const location = String(fd.get("location") || "").trim() || "China";
    const primaryColor = String(fd.get("primaryColor") || "#1D4ED8").trim();
    const heroTitle = String(fd.get("heroTitle") || "").trim() || `${shortName} — Direct OEM/ODM Manufacturer`;
    const heroSubtitle = String(fd.get("heroSubtitle") || "").trim() || "Factory-direct export manufacturing with transparent MOQ and DDP/FOB shipping.";
    const certifications = String(fd.get("certifications") || "ISO 9001, CE, RoHS")
      .split(/[,，]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const tradeTerms = String(fd.get("tradeTerms") || "FOB, CIF, or DDP door-to-door to US/EU/UK").trim();
    const returnWindowDays = Math.max(7, Math.min(365, Number(fd.get("returnWindowDays")) || 30));

    let products: BuilderProduct[] = [];
    try {
      const parsed = JSON.parse(String(fd.get("productsJson") || "[]"));
      if (Array.isArray(parsed)) products = parsed;
    } catch {
      return json({ ok: false as const, error: "产品 JSON 格式有误，请检查语法。" }, { status: 400 });
    }
    if (products.length === 0) {
      return json({ ok: false as const, error: "至少需要 1 个产品条目。" }, { status: 400 });
    }

    const bundle = buildDeployableBundle({
      brandName,
      shortName,
      domain,
      email,
      whatsapp,
      location,
      primaryColor,
      heroTitle,
      heroSubtitle,
      certifications,
      tradeTerms,
      returnWindowDays,
      products,
    });

    return json({ ok: true as const, intent: "generate" as const, bundle });
  }

  if (intent === "batch_track") {
    const brandOrDomain = String(fd.get("brandOrDomain") || "").trim().slice(0, 120);
    const engineRaw = String(fd.get("engine") || "perplexity").trim();
    const engine: CitationEngine =
      engineRaw === "chatgpt" || engineRaw === "deepseek" || engineRaw === "gemini" ? engineRaw : "perplexity";
    const queries = String(fd.get("queries") || "")
      .split(/\r?\n/)
      .map((q) => q.trim())
      .filter(Boolean)
      .slice(0, 10);

    if (!brandOrDomain) {
      return json({ ok: false as const, error: "请输入客户品牌名或独立站域名。" }, { status: 400 });
    }
    if (queries.length === 0) {
      return json({ ok: false as const, error: "请至少输入 1 个买家提问（每行 1 个，最多 10 个）。" }, { status: 400 });
    }

    const rows = await Promise.all(
      queries.map(async (q) => {
        try {
          const res = await checkLiveAiRank({
            query: q,
            brandOrDomain,
            engine,
            usageShop: `builder:${auth.account.id}`,
          });
          return {
            query: q,
            ok: true,
            rank: res.yourRank,
            engineLabel: res.engineLabel,
            topCompetitor: res.topResults[0]?.brand || "",
            citations: res.citations.slice(0, 5),
            summary: res.summary || "",
          };
        } catch (err) {
          return {
            query: q,
            ok: false,
            rank: null as number | null,
            engineLabel: engine,
            topCompetitor: "",
            citations: [] as string[],
            summary: err instanceof Error ? err.message : "Query failed",
          };
        }
      })
    );

    const mentionedCount = rows.filter((r) => r.rank !== null).length;
    const mentionRate = Math.round((mentionedCount / rows.length) * 100);
    const rankedList = rows.filter((r) => r.rank !== null).map((r) => r.rank as number);
    const avgRank = rankedList.length
      ? Number((rankedList.reduce((a, b) => a + b, 0) / rankedList.length).toFixed(1))
      : null;

    const compCounts = new Map<string, number>();
    const domainCounts = new Map<string, number>();
    for (const r of rows) {
      if (r.topCompetitor) compCounts.set(r.topCompetitor, (compCounts.get(r.topCompetitor) || 0) + 1);
      for (const u of r.citations) {
        try {
          const host = new URL(u).hostname.replace(/^www\./, "");
          domainCounts.set(host, (domainCounts.get(host) || 0) + 1);
        } catch {
          // ignore
        }
      }
    }

    const topCompetitors = [...compCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));
    const topCitedDomains = [...domainCounts.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([host, count]) => ({ host, count }));

    const reportMd = [
      `# GEO 品牌提及率（Share of Voice）实测报告`,
      `- **目标品牌/域名**：${brandOrDomain}`,
      `- **检测引擎**：${rows[0]?.engineLabel || engine}`,
      `- **检测时间**：${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`,
      `- **核心指标**：提及率 **${mentionRate}%**（${mentionedCount}/${rows.length} 词上榜）｜平均推荐位：**${avgRank ? `#${avgRank}` : "未上榜"}**`,
      ``,
      `## 逐词实测明细`,
      `| 买家提问 | 推荐位 | 首推竞品 | 引用来源数 |`,
      `| :--- | :---: | :--- | :---: |`,
      ...rows.map((r) => `| ${r.query} | ${r.rank ? `#${r.rank}` : "未上榜"} | ${r.topCompetitor || "-"} | ${r.citations.length} |`),
      ``,
      topCitedDomains.length
        ? `## 高频引用域名\n` + topCitedDomains.map((d) => `- ${d.host}（被引用 ${d.count} 次）`).join("\n")
        : "",
    ]
      .filter(Boolean)
      .join("\n");

    return json({
      ok: true as const,
      intent: "batch_track" as const,
      trackResult: {
        brandOrDomain,
        engine,
        mentionRate,
        mentionedCount,
        totalQueries: rows.length,
        avgRank,
        topCompetitors,
        topCitedDomains,
        rows,
        reportMd,
      },
    });
  }

  return json({ ok: false as const, error: "Unsupported action." }, { status: 400 });
};

const DEFAULT_PRODUCTS_JSON = JSON.stringify(
  [
    {
      sku: "APX-CNC-304",
      name: "5-Axis CNC Machined Stainless Steel Manifold",
      category: "CNC Machining",
      summary: "High-pressure 304/316L hydraulic manifold machined to ±0.005mm tolerance with full CMM report.",
      fobPriceUsd: "$18.50 – $42.00 / pcs",
      moq: "50 pcs",
      leadTimeDays: "12–18 days",
      specs: [
        { label: "Material", value: "SUS304 / SUS316L" },
        { label: "Tolerance", value: "±0.005 mm" },
        { label: "Pressure", value: "Up to 350 Bar" },
      ],
    },
  ],
  null,
  2
);

export default function BuilderWorkspacePage() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const nav = useNavigation();
  const [workspaceTab, setWorkspaceTab] = useState<"builder" | "tracker">("builder");
  const [activeFile, setActiveFile] = useState<"indexHtml" | "robotsTxt" | "llmsTxt" | "sitemapXml" | "dockerfile">("indexHtml");
  const [showPreviewModal, setShowPreviewModal] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!data.authorized) {
    return (
      <main style={{ minHeight: "100vh", background: "#0F172A", color: "#F8FAFC", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "Inter, system-ui, sans-serif" }}>
        <div style={{ width: "100%", maxWidth: 420, background: "#1E293B", border: "1px solid rgba(148,163,184,0.22)", borderRadius: 18, padding: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#34D399", marginBottom: 6 }}>RANKPULSE · PROTECTED WORKSPACE</div>
          <h1 style={{ margin: "0 0 8px", fontSize: 22, fontWeight: 900 }}>独立站一键生成工作台</h1>
          <p style={{ margin: "0 0 20px", fontSize: 13, color: "#94A3B8", lineHeight: 1.6 }}>
            本接口受账号权限保护，未登录不允许使用。请输入管理员密钥（ADMIN_SECRET）或已分配的建站账号密钥登录。
          </p>
          {actionData && !actionData.ok && "error" in actionData && (
            <div style={{ marginBottom: 14, padding: "10px 12px", borderRadius: 10, background: "rgba(239,68,68,0.16)", border: "1px solid rgba(239,68,68,0.4)", color: "#FCA5A5", fontSize: 13 }}>
              {actionData.error}
            </div>
          )}
          <Form method="post" style={{ display: "grid", gap: 14 }}>
            <input type="hidden" name="intent" value="login" />
            <label style={{ display: "grid", gap: 6, fontSize: 13, fontWeight: 700 }}>
              访问密钥（Access Key / Admin Secret）
              <input
                type="password"
                name="accessKey"
                required
                placeholder="输入管理员密钥或 rpb_ 开头账号密钥"
                style={{ padding: "11px 12px", borderRadius: 10, border: "1px solid rgba(148,163,184,0.3)", background: "#0F172A", color: "#F8FAFC", fontSize: 13 }}
              />
            </label>
            <button
              type="submit"
              disabled={nav.state === "submitting"}
              style={{ padding: "11px 16px", borderRadius: 10, border: "none", background: "#10B981", color: "#052E16", fontWeight: 800, fontSize: 14, cursor: "pointer" }}
            >
              {nav.state === "submitting" ? "验证中…" : "登录工作台 →"}
            </button>
          </Form>
          <div style={{ marginTop: 16, fontSize: 12, color: "#64748B", display: "flex", justifyContent: "space-between" }}>
            <Link to="/" style={{ color: "#94A3B8", textDecoration: "none" }}>← 返回官网首页</Link>
            <Link to="/build" style={{ color: "#818CF8", textDecoration: "none" }}>建站服务说明 ↗</Link>
          </div>
        </div>
      </main>
    );
  }

  const generatedBundle =
    actionData && actionData.ok && "bundle" in actionData ? actionData.bundle : null;
  const trackResult =
    actionData && actionData.ok && "trackResult" in actionData ? actionData.trackResult : null;
  const currentTab = trackResult && workspaceTab === "builder" ? "tracker" : workspaceTab;

  const downloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openExternalPreview = (html: string) => {
    const win = window.open("", "_blank");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
    } else {
      setShowPreviewModal(true);
    }
  };

  return (
    <main style={{ minHeight: "100vh", background: "#0B1120", color: "#F8FAFC", padding: "24px 20px 60px", fontFamily: "Inter, system-ui, sans-serif" }}>
      <div style={{ maxWidth: 1180, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, paddingBottom: 18, borderBottom: "1px solid rgba(148,163,184,0.16)", marginBottom: 24 }}>
          <div>
            <div style={{ fontSize: 11, fontWeight: 800, color: "#34D399", letterSpacing: "0.06em" }}>
              RANKPULSE BUILDER · 已登录：{data.account.name}（{data.isSuperAdmin ? "超级管理员" : "建站账号"}）
            </div>
            <h1 style={{ margin: "4px 0 0", fontSize: 24, fontWeight: 900 }}>外贸独立站一键生成与部署工作台</h1>
          </div>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <Link to="/admin" style={{ fontSize: 12, color: "#94A3B8", textDecoration: "none" }}>管理后台</Link>
            <Link to="/" style={{ fontSize: 12, color: "#94A3B8", textDecoration: "none" }}>官网首页</Link>
            <Form method="post">
              <input type="hidden" name="intent" value="logout" />
              <button type="submit" style={{ padding: "7px 12px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.3)", background: "transparent", color: "#CBD5E1", fontSize: 12, fontWeight: 700, cursor: "pointer" }}>
                退出登录
              </button>
            </Form>
          </div>
        </header>

        <div style={{ display: "flex", gap: 10, marginBottom: 20, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => setWorkspaceTab("builder")}
            style={{
              padding: "9px 16px",
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 800,
              cursor: "pointer",
              border: currentTab === "builder" ? "1px solid #34D399" : "1px solid rgba(148,163,184,0.28)",
              background: currentTab === "builder" ? "rgba(16,185,129,0.2)" : "#111827",
              color: "#F8FAFC",
            }}
          >
            🏗️ 外贸独立站一键生成
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceTab("tracker")}
            style={{
              padding: "9px 16px",
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 800,
              cursor: "pointer",
              border: currentTab === "tracker" ? "1px solid #818CF8" : "1px solid rgba(148,163,184,0.28)",
              background: currentTab === "tracker" ? "rgba(99,102,241,0.24)" : "#111827",
              color: "#F8FAFC",
            }}
          >
            📊 批量多词 GEO 提及率追踪（含 DeepSeek 联网）
          </button>
        </div>

        {currentTab === "tracker" ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 22, alignItems: "start" }}>
            <section style={{ background: "#111827", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16, padding: 22 }}>
              <h2 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 800 }}>1. 配置客户批量监测词（1–10 词并发实测）</h2>
              {actionData && !actionData.ok && "error" in actionData && (
                <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 10, background: "rgba(239,68,68,0.16)", border: "1px solid rgba(239,68,68,0.4)", color: "#FCA5A5", fontSize: 13 }}>
                  {actionData.error}
                </div>
              )}
              <Form method="post" style={{ display: "grid", gap: 12 }}>
                <input type="hidden" name="intent" value="batch_track" />
                <label style={lbl}>
                  客户品牌名或独立站域名 *
                  <input name="brandOrDomain" required defaultValue={trackResult?.brandOrDomain || ""} placeholder="例如：allbirds.com 或 某制冷设备品牌" style={inp} />
                </label>
                <label style={lbl}>
                  AI 联网监测引擎 *
                  <select name="engine" defaultValue={trackResult?.engine || "deepseek"} style={inp}>
                    <option value="deepseek">DeepSeek 联网搜索（国内/出海通用）</option>
                    <option value="perplexity">Perplexity Web Search（海外主力）</option>
                    <option value="chatgpt">ChatGPT Search（海外主力）</option>
                    <option value="gemini">Gemini Web Search</option>
                  </select>
                </label>
                <label style={lbl}>
                  核心买家提问列表（每行 1 个，最多 10 个）*
                  <textarea
                    name="queries"
                    rows={7}
                    required
                    defaultValue={"best eco friendly running shoes under $150\nmost comfortable washable wool sneakers\nbest sustainable travel shoes for walking"}
                    style={inp}
                  />
                </label>
                <button
                  type="submit"
                  disabled={nav.state === "submitting"}
                  style={{ padding: "12px 18px", borderRadius: 10, border: "none", background: "#6366F1", color: "#FFFFFF", fontWeight: 800, fontSize: 14, cursor: "pointer" }}
                >
                  {nav.state === "submitting" ? "多词并发实测中（约 10–20 秒）…" : "开始批量实测并生成客户月报 →"}
                </button>
              </Form>
            </section>

            <section style={{ background: "#111827", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16, padding: 22 }}>
              <h2 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 800 }}>2. Share of Voice 提及率与竞品/引用分析</h2>
              {!trackResult ? (
                <p style={{ margin: 0, fontSize: 13, color: "#94A3B8", lineHeight: 1.6 }}>
                  对标开源项目 Elmo / Gego：输入客户的 3–10 个真实买家提问，一键统计总体品牌提及率、平均推荐位、首推竞品、高频引用域名，并直接导出 Markdown 月报交付给托管客户。
                </p>
              ) : (
                <div style={{ display: "grid", gap: 14 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
                    <div style={{ padding: 12, borderRadius: 10, background: "#0F172A", border: "1px solid rgba(52,211,153,0.35)" }}>
                      <div style={{ fontSize: 11, color: "#94A3B8" }}>品牌提及率 (SOV)</div>
                      <div style={{ fontSize: 24, fontWeight: 900, color: "#34D399" }}>{trackResult.mentionRate}%</div>
                      <div style={{ fontSize: 11, color: "#64748B" }}>{trackResult.mentionedCount}/{trackResult.totalQueries} 词上榜</div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 10, background: "#0F172A", border: "1px solid rgba(129,140,248,0.35)" }}>
                      <div style={{ fontSize: 11, color: "#94A3B8" }}>平均推荐位</div>
                      <div style={{ fontSize: 24, fontWeight: 900, color: "#A5B4FC" }}>{trackResult.avgRank ? `#${trackResult.avgRank}` : "—"}</div>
                      <div style={{ fontSize: 11, color: "#64748B" }}>{trackResult.engine}</div>
                    </div>
                    <div style={{ padding: 12, borderRadius: 10, background: "#0F172A", border: "1px solid rgba(251,191,36,0.35)" }}>
                      <div style={{ fontSize: 11, color: "#94A3B8" }}>头号竞品</div>
                      <div style={{ fontSize: 15, fontWeight: 800, color: "#FDE68A", marginTop: 4 }}>{trackResult.topCompetitors[0]?.name || "—"}</div>
                    </div>
                  </div>

                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                      <thead>
                        <tr style={{ borderBottom: "1px solid rgba(148,163,184,0.2)", color: "#94A3B8" }}>
                          <th style={{ textAlign: "left", padding: "8px 6px" }}>买家提问</th>
                          <th style={{ textAlign: "center", padding: "8px 6px" }}>排名</th>
                          <th style={{ textAlign: "left", padding: "8px 6px" }}>首推竞品</th>
                        </tr>
                      </thead>
                      <tbody>
                        {trackResult.rows.map((r) => (
                          <tr key={r.query} style={{ borderBottom: "1px solid rgba(148,163,184,0.1)" }}>
                            <td style={{ padding: "8px 6px", color: "#E2E8F0" }}>{r.query}</td>
                            <td style={{ padding: "8px 6px", textAlign: "center", fontWeight: 800, color: r.rank ? "#34D399" : "#FCA5A5" }}>
                              {r.rank ? `#${r.rank}` : "未上榜"}
                            </td>
                            <td style={{ padding: "8px 6px", color: "#94A3B8" }}>{r.topCompetitor || "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {trackResult.topCitedDomains.length > 0 && (
                    <div style={{ fontSize: 12, color: "#CBD5E1" }}>
                      <strong>高频引用来源域名：</strong>{" "}
                      {trackResult.topCitedDomains.map((d) => `${d.host} (${d.count})`).join(" · ")}
                    </div>
                  )}

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(trackResult.reportMd).then(() => {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1800);
                        }).catch(() => {});
                      }}
                      style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#10B981", color: "#052E16", fontWeight: 800, fontSize: 12, cursor: "pointer" }}
                    >
                      {copied ? "已复制 Markdown 月报 ✓" : "一键复制 Markdown 客户月报"}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadFile(`geo-sov-report-${trackResult.brandOrDomain.replace(/[^a-z0-9.-]/gi, "_")}.md`, trackResult.reportMd)}
                      style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.35)", background: "#1E293B", color: "#F8FAFC", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      下载 .md 报告 ↓
                    </button>
                  </div>
                </div>
              )}
            </section>
          </div>
        ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(360px, 1fr))", gap: 22, alignItems: "start" }}>
          {/* Left: Site Generator Form */}
          <section style={{ background: "#111827", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16, padding: 22 }}>
            <h2 style={{ margin: "0 0 14px", fontSize: 17, fontWeight: 800 }}>1. 填写客户资料，一键生成独立站</h2>
            {actionData && !actionData.ok && "error" in actionData && (
              <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 10, background: "rgba(239,68,68,0.16)", border: "1px solid rgba(239,68,68,0.4)", color: "#FCA5A5", fontSize: 13 }}>
                {actionData.error}
              </div>
            )}
            <Form method="post" style={{ display: "grid", gap: 12 }}>
              <input type="hidden" name="intent" value="generate" />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={lbl}>公司全称<input name="brandName" defaultValue="Apex Industrial Manufacturing Co., Ltd." style={inp} /></label>
                <label style={lbl}>品牌简称<input name="shortName" defaultValue="Apex Industrial" style={inp} /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                <label style={lbl}>目标域名<input name="domain" defaultValue="https://apex-industrial-demo.com" style={inp} /></label>
                <label style={lbl}>询盘邮箱<input name="email" defaultValue="sales@apex-industrial-demo.com" style={inp} /></label>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 100px", gap: 10 }}>
                <label style={lbl}>WhatsApp<input name="whatsapp" defaultValue="+86 138 0000 0000" style={inp} /></label>
                <label style={lbl}>所在地<input name="location" defaultValue="Ningbo, China" style={inp} /></label>
                <label style={lbl}>主色调<input name="primaryColor" defaultValue="#1D4ED8" style={inp} /></label>
              </div>
              <label style={lbl}>Hero 主标题<input name="heroTitle" defaultValue="Precision CNC & Hydraulic Components for US & EU Buyers" style={inp} /></label>
              <label style={lbl}>Hero 副标题<textarea name="heroSubtitle" rows={2} defaultValue="Factory-direct OEM/ODM manufacturing with 100% dimensional inspection, transparent MOQ, and DDP/FOB shipping." style={inp} /></label>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 110px", gap: 10 }}>
                <label style={lbl}>资质认证（逗号分隔）<input name="certifications" defaultValue="ISO 9001:2015, CE, RoHS" style={inp} /></label>
                <label style={lbl}>贸易/税务条款<input name="tradeTerms" defaultValue="FOB, CIF, or DDP door-to-door" style={inp} /></label>
                <label style={lbl}>退换天数<input type="number" name="returnWindowDays" defaultValue="30" style={inp} /></label>
              </div>
              <label style={lbl}>
                产品目录与规格 JSON（纯文本 HTML 参数表数据源）
                <textarea name="productsJson" rows={10} defaultValue={DEFAULT_PRODUCTS_JSON} style={{ ...inp, fontFamily: "ui-monospace, monospace", fontSize: 12 }} />
              </label>
              <button
                type="submit"
                disabled={nav.state === "submitting"}
                style={{ padding: "12px 18px", borderRadius: 10, border: "none", background: "#10B981", color: "#052E16", fontWeight: 800, fontSize: 14, cursor: "pointer" }}
              >
                {nav.state === "submitting" ? "生成中…" : "一键生成可部署独立站 →"}
              </button>
            </Form>
          </section>

          {/* Right: Output + Account Management */}
          <div style={{ display: "grid", gap: 20 }}>
            <section style={{ background: "#111827", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16, padding: 22 }}>
              <h2 style={{ margin: "0 0 12px", fontSize: 17, fontWeight: 800 }}>2. 生成产物（在线预览 &amp; 一键下载部署）</h2>
              {!generatedBundle ? (
                <p style={{ margin: 0, fontSize: 13, color: "#94A3B8", lineHeight: 1.6 }}>
                  在左侧填写或调整客户资料后点击「一键生成可部署独立站」，此处将实时产出可直接上传 Cloudflare Pages 或 Cloud Run 的完整 <code>index.html</code>、<code>robots.txt</code>、<code>llms.txt</code>、<code>sitemap.xml</code> 和 <code>Dockerfile</code>。
                </p>
              ) : (
                <div style={{ display: "grid", gap: 12 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {(
                      [
                        ["indexHtml", "index.html"],
                        ["robotsTxt", "robots.txt"],
                        ["llmsTxt", "llms.txt"],
                        ["sitemapXml", "sitemap.xml"],
                        ["dockerfile", "Dockerfile"],
                      ] as const
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setActiveFile(k)}
                        style={{
                          padding: "6px 10px",
                          borderRadius: 8,
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: "pointer",
                          border: activeFile === k ? "1px solid #34D399" : "1px solid rgba(148,163,184,0.28)",
                          background: activeFile === k ? "rgba(16,185,129,0.2)" : "#0F172A",
                          color: "#F8FAFC",
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <pre style={{ margin: 0, padding: 12, borderRadius: 10, background: "#020617", border: "1px solid rgba(148,163,184,0.2)", color: "#E2E8F0", fontSize: 11.5, maxHeight: 300, overflow: "auto", whiteSpace: "pre-wrap" }}>
                    {generatedBundle[activeFile]}
                  </pre>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => setShowPreviewModal(true)}
                      style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#6366F1", color: "#fff", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      实时预览成品站 ↗
                    </button>
                    <button
                      type="button"
                      onClick={() => openExternalPreview(generatedBundle.indexHtml)}
                      style={{ padding: "8px 12px", borderRadius: 8, border: "1px solid rgba(129,140,248,0.45)", background: "rgba(99,102,241,0.14)", color: "#C7D2FE", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      新标签页打开
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(generatedBundle[activeFile]).then(() => {
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1800);
                        }).catch(() => {});
                      }}
                      style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.35)", background: "#1E293B", color: "#F8FAFC", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      {copied ? "已复制 ✓" : "复制当前文件"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const map = {
                          indexHtml: "index.html",
                          robotsTxt: "robots.txt",
                          llmsTxt: "llms.txt",
                          sitemapXml: "sitemap.xml",
                          dockerfile: "Dockerfile",
                        };
                        downloadFile(map[activeFile], generatedBundle[activeFile]);
                      }}
                      style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid rgba(52,211,153,0.45)", background: "rgba(16,185,129,0.16)", color: "#6EE7B7", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                    >
                      下载当前文件 ↓
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Super Admin Account Management */}
            {data.isSuperAdmin && (
              <section style={{ background: "#111827", border: "1px solid rgba(148,163,184,0.18)", borderRadius: 16, padding: 22 }}>
                <h2 style={{ margin: "0 0 10px", fontSize: 17, fontWeight: 800 }}>🔐 建站工作台账号管理（仅超管可见）</h2>
                <p style={{ margin: "0 0 14px", fontSize: 12.5, color: "#94A3B8" }}>
                  可为客户或运营同事分配独立访问密钥（<code>rpb_...</code>），数据库仅存 SHA-256 哈希，支持随时吊销。
                </p>

                {actionData && actionData.ok && "createdKey" in actionData && (
                  <div style={{ marginBottom: 14, padding: "12px 14px", borderRadius: 10, background: "rgba(16,185,129,0.16)", border: "1px solid rgba(52,211,153,0.45)", fontSize: 12.5 }}>
                    <strong style={{ color: "#6EE7B7", display: "block", marginBottom: 4 }}>
                      ✓ 已开通账号「{actionData.createdName}」（密钥仅展示这一次，请立即保存）：
                    </strong>
                    <code style={{ color: "#FFFFFF", wordBreak: "break-all", fontSize: 13 }}>{actionData.createdKey}</code>
                  </div>
                )}

                <Form method="post" style={{ display: "flex", gap: 8, marginBottom: 16 }}>
                  <input type="hidden" name="intent" value="create_account" />
                  <input
                    name="accountName"
                    required
                    placeholder="输入账号名 / 客户备注（如：宁波液压厂）"
                    style={{ ...inp, flex: 1 }}
                  />
                  <button
                    type="submit"
                    style={{ padding: "9px 14px", borderRadius: 9, border: "none", background: "#6366F1", color: "#fff", fontWeight: 700, fontSize: 12.5, cursor: "pointer", whiteSpace: "nowrap" }}
                  >
                    + 开通新账号
                  </button>
                </Form>

                {data.accounts.length === 0 ? (
                  <div style={{ fontSize: 12.5, color: "#64748B" }}>暂未开通子账号（当前仅超管可用）。</div>
                ) : (
                  <div style={{ display: "grid", gap: 8 }}>
                    {data.accounts.map((acc) => (
                      <div key={acc.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 12px", borderRadius: 10, background: "#0F172A", border: "1px solid rgba(148,163,184,0.16)", fontSize: 12.5 }}>
                        <div>
                          <strong style={{ color: "#F8FAFC" }}>{acc.name}</strong>
                          <span style={{ marginLeft: 8, color: "#64748B", fontSize: 11 }}>{acc.createdAt.slice(0, 10)}</span>
                        </div>
                        <Form method="post">
                          <input type="hidden" name="intent" value="delete_account" />
                          <input type="hidden" name="accountId" value={acc.id} />
                          <button type="submit" style={{ padding: "4px 10px", borderRadius: 6, border: "1px solid rgba(239,68,68,0.4)", background: "rgba(239,68,68,0.14)", color: "#FCA5A5", fontSize: 11, fontWeight: 700, cursor: "pointer" }}>
                            吊销
                          </button>
                        </Form>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
        )}
      </div>

      {showPreviewModal && generatedBundle && (
        <div
          onClick={() => setShowPreviewModal(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100,
            background: "rgba(2,6,23,0.82)",
            display: "flex",
            flexDirection: "column",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              flex: 1,
              display: "flex",
              flexDirection: "column",
              background: "#FFFFFF",
              borderRadius: 14,
              overflow: "hidden",
              border: "1px solid rgba(148,163,184,0.3)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 16px", background: "#0F172A", color: "#F8FAFC" }}>
              <strong style={{ fontSize: 13 }}>成品独立站实时预览（可直接滚动检查排版、参数表与样式）</strong>
              <button
                type="button"
                onClick={() => setShowPreviewModal(false)}
                style={{ padding: "6px 12px", borderRadius: 8, border: "1px solid rgba(148,163,184,0.35)", background: "#1E293B", color: "#F8FAFC", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
              >
                关闭预览 ✕
              </button>
            </div>
            <iframe
              title="Generated Storefront Preview"
              srcDoc={generatedBundle.indexHtml}
              sandbox=""
              style={{ flex: 1, width: "100%", border: "none", background: "#FFFFFF" }}
            />
          </div>
        </div>
      )}
    </main>
  );
}

const lbl: React.CSSProperties = { display: "grid", gap: 5, fontSize: 12.5, fontWeight: 700, color: "#CBD5E1" };
const inp: React.CSSProperties = { padding: "9px 11px", borderRadius: 9, border: "1px solid rgba(148,163,184,0.28)", background: "#0F172A", color: "#F8FAFC", fontSize: 13, width: "100%" };

export const headers: HeadersFunction = () => privatePageHeaders();
