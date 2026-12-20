import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
import prisma from "../db.server";
import { checkLiveAiRank } from "../services/llm-optimizer.server";
import { getTrustedClientIp } from "../services/check.server";
import { agencyApiKeyHash, agencySessionToken, readCookie, safeEqualText } from "../services/auth-tokens.server";
import { authLoginLimiter } from "../services/rate-limit.server";
import { privatePageHeaders } from "../services/security-headers.server";

export const meta: MetaFunction = () => [
  { title: "RankPulse Agency Portal — Multi-Store AI Price Guard & White-Label Reports" },
];

async function resolveAgencyAuth(request: Request) {
  const adminSecret = (process.env.ADMIN_SECRET || "").trim();
  const token = readCookie(request.headers.get("cookie"), "rp_agency_token");
  if (!token) return null;

  if (adminSecret.length >= 8 && safeEqualText(token, agencySessionToken(adminSecret))) {
    return {
      isSuperAdmin: true,
      agency: {
        id: "super-admin",
        name: "RankPulse Agency HQ",
        brandLogoUrl: "",
        tier: "UNLIMITED",
        maxStores: 999,
        shops: [] as string[],
      },
    };
  }

  // 直接按主键/唯一键精准查（token 即存储的 apiKey 哈希），不再全表扫描
  const acc = await prisma.agencyAccount.findUnique({ where: { apiKey: token } });
  if (acc) {
    let shops: string[] = [];
    try {
      const parsed = JSON.parse(acc.shopsJson || "[]");
      if (Array.isArray(parsed)) shops = parsed.map(String);
    } catch {
      shops = [];
    }
    return {
      isSuperAdmin: false,
      agency: {
        id: acc.id,
        name: acc.name,
        brandLogoUrl: acc.brandLogoUrl,
        tier: acc.tier || "STARTER",
        maxStores: acc.maxStores || 5,
        shops: shops.slice(0, acc.maxStores || 5),
      },
    };
  }
  return null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const auth = await resolveAgencyAuth(request);
  if (!auth) {
    return json({ authorized: false as const }, { status: 403 });
  }

  const url = new URL(request.url);
  const reportShop = url.searchParams.get("reportShop") || "";

  const allShops = await prisma.shopSettings.findMany({
    where: auth.isSuperAdmin
      ? undefined
      : { shop: { in: auth.agency.shops.length > 0 ? auth.agency.shops : ["__none__"] } },
    orderBy: { updatedAt: "desc" },
  });

  const shopNames = allShops.map((s) => s.shop);
  const validReportShop = reportShop && shopNames.includes(reportShop) ? reportShop : "";
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [geoStats, optimizedStats, openAlertCounts, recentAlerts, reportRanks, reportTraffic] = await Promise.all([
    prisma.productGeoRecord.groupBy({
      by: ["shop"],
      where: { shop: { in: shopNames } },
      _count: { _all: true },
      _avg: { geoScore: true },
    }),
    prisma.productGeoRecord.groupBy({
      by: ["shop"],
      where: { shop: { in: shopNames }, isOptimized: true },
      _count: { _all: true },
    }),
    prisma.hallucinationAlert.groupBy({
      by: ["shop"],
      where: { shop: { in: shopNames }, fixed: false },
      _count: { _all: true },
    }),
    validReportShop
      ? prisma.hallucinationAlert
          .findMany({
            where: { shop: validReportShop },
            orderBy: [{ fixed: "asc" }, { createdAt: "desc" }],
            take: 25,
            select: {
              id: true,
              productTitle: true,
              engine: true,
              errorType: true,
              aiClaimedValue: true,
              verifiedValue: true,
              rawAnswer: true,
              citationsJson: true,
              fixed: true,
              createdAt: true,
            },
          })
          .catch(() =>
            prisma.hallucinationAlert
              .findMany({
                where: { shop: validReportShop },
                orderBy: [{ fixed: "asc" }, { createdAt: "desc" }],
                take: 25,
                select: {
                  id: true,
                  productTitle: true,
                  engine: true,
                  errorType: true,
                  aiClaimedValue: true,
                  verifiedValue: true,
                  fixed: true,
                  createdAt: true,
                },
              })
              .then((rows) => rows.map((r) => ({ ...r, rawAnswer: "", citationsJson: "[]" })))
          )
      : Promise.resolve([]),
    validReportShop
      ? prisma.rankHistory
          .findMany({
            where: { shop: validReportShop },
            orderBy: { createdAt: "desc" },
            take: 8,
            select: {
              id: true,
              keyword: true,
              engine: true,
              rank: true,
              topCompetitor: true,
              createdAt: true,
            },
          })
          .catch(() => [])
      : Promise.resolve([]),
    validReportShop
      ? prisma.aiTrafficEvent
          .groupBy({
            by: ["source"],
            where: { shop: validReportShop, createdAt: { gte: since30d } },
            _count: { _all: true },
          })
          .catch(() => [])
      : Promise.resolve([]),
  ]);

  const geoMap = new Map(geoStats.map((g) => [g.shop, g]));
  const optMap = new Map(optimizedStats.map((o) => [o.shop, o._count._all]));
  const alertMap = new Map(openAlertCounts.map((a) => [a.shop, a._count._all]));

  const stores = allShops.map((s) => {
    const g = geoMap.get(s.shop);
    return {
      shop: s.shop,
      primaryDomain: s.primaryDomain || s.shop,
      plan: s.plan,
      totalProducts: g?._count._all ?? 0,
      optimizedProducts: optMap.get(s.shop) ?? 0,
      avgScore: Math.round(g?._avg.geoScore ?? 0),
      openAlerts: alertMap.get(s.shop) ?? 0,
      aiQueryCount: s.aiQueryCount,
    };
  });

  const trafficCountMap = new Map(reportTraffic.map((t) => [t.source, t._count._all]));
  const humanTrafficTotal =
    (trafficCountMap.get("chatgpt") ?? 0) +
    (trafficCountMap.get("perplexity") ?? 0) +
    (trafficCountMap.get("claude") ?? 0) +
    (trafficCountMap.get("gemini") ?? 0);

  return json({
    authorized: true as const,
    isSuperAdmin: auth.isSuperAdmin,
    agency: auth.agency,
    stores,
    reportShop: validReportShop,
    reportAlerts: recentAlerts.map((a) => {
      let citations: string[] = [];
      try {
        const parsed = JSON.parse(a.citationsJson || "[]");
        if (Array.isArray(parsed)) citations = parsed.filter((u): u is string => typeof u === "string").slice(0, 4);
      } catch {
        citations = [];
      }
      return {
        id: a.id,
        productTitle: a.productTitle,
        engine: a.engine,
        errorType: a.errorType,
        aiClaimedValue: a.aiClaimedValue,
        verifiedValue: a.verifiedValue,
        rawAnswer: a.rawAnswer,
        citations,
        fixed: a.fixed,
        createdAt: a.createdAt.toISOString(),
      };
    }),
    reportRanks: reportRanks.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
    })),
    reportTrafficSummary: {
      total: humanTrafficTotal,
      chatgpt: trafficCountMap.get("chatgpt") ?? 0,
      perplexity: trafficCountMap.get("perplexity") ?? 0,
      claude: trafficCountMap.get("claude") ?? 0,
      gemini: trafficCountMap.get("gemini") ?? 0,
    },
    generatedAt: new Date().toISOString(),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");

  if (intent === "login") {
    const loginIp = getTrustedClientIp(request);
    const limit = authLoginLimiter.consume(`agency-login:${loginIp}`, 10, 10 * 60 * 1000);
    if (!limit.allowed) {
      await new Promise((r) => setTimeout(r, 400));
      return json(
        { ok: false, message: "Too many sign-in attempts. Please try again later." },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }
    const key = String(fd.get("apiKey") || "").trim();
    const adminSecret = (process.env.ADMIN_SECRET || "").trim();
    const isHttps = new URL(request.url).protocol === "https:";

    let cookieToken = "";
    if (adminSecret.length >= 8 && safeEqualText(key, adminSecret)) {
      cookieToken = agencySessionToken(adminSecret);
    } else if (key.length >= 8) {
      const keyHash = agencyApiKeyHash(key);
      const foundHashed = await prisma.agencyAccount.findUnique({ where: { apiKey: keyHash } });
      if (foundHashed) {
        cookieToken = keyHash;
      } else if (/^rpa_[0-9a-f]{32}$/.test(key)) {
        // 仅允许合法原始 rpa_ 格式触发历史明文 Key 原地升级，彻底防止 pass-the-hash 覆盖账号
        const foundLegacy = await prisma.agencyAccount.findUnique({ where: { apiKey: key } });
        if (foundLegacy) {
          await prisma.agencyAccount.update({
            where: { id: foundLegacy.id },
            data: { apiKey: keyHash },
          });
          cookieToken = keyHash;
        }
      }
    }

    if (cookieToken) {
      return redirect("/agency", {
        headers: {
          "Set-Cookie": `rp_agency_token=${encodeURIComponent(cookieToken)}; Path=/agency; HttpOnly; SameSite=Lax;${isHttps ? " Secure;" : ""} Max-Age=86400`,
        },
      });
    }
    await new Promise((r) => setTimeout(r, 800));
    return json({ ok: false, message: "Invalid Agency Key. Please check your credentials and try again." }, { status: 403 });
  }

  const auth = await resolveAgencyAuth(request);
  if (!auth) return json({ ok: false, message: "Forbidden" }, { status: 403 });

  if (intent === "save_branding" && !auth.isSuperAdmin) {
    const name = String(fd.get("name") || "").trim().slice(0, 80) || "Partner Agency";
    const rawLogo = String(fd.get("brandLogoUrl") || "").trim().slice(0, 300);
    const brandLogoUrl = /^https:\/\//i.test(rawLogo) ? rawLogo : "";
    await prisma.agencyAccount.update({
      where: { id: auth.agency.id },
      data: { name, brandLogoUrl },
    });
    return json({ ok: true, intent: "save_branding" as const, message: "White-label branding saved." });
  }

  if (intent === "prospect_audit") {
    const rawDomain = String(fd.get("prospectDomain") || "")
      .replace(/^https?:\/\//i, "")
      .replace(/\/.*$/, "")
      .trim()
      .toLowerCase();
    const keyword = String(fd.get("prospectKeyword") || "")
      .replace(/[\r\n\t]+/g, " ")
      .trim()
      .slice(0, 80);

    if (!rawDomain || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(rawDomain)) {
      return json({ ok: false, intent: "prospect_audit" as const, message: "Please enter a valid prospect domain (e.g. brand.com)." }, { status: 400 });
    }
    if (!keyword || keyword.length < 3) {
      return json({ ok: false, intent: "prospect_audit" as const, message: "Please enter a buyer search query (3-80 chars)." }, { status: 400 });
    }

    // 每代理商每小时最多 15 次售前体检，防刷爆 API 成本
    const hourBucket = new Date().toISOString().slice(0, 13);
    const agencyKey = `agency:${auth.agency.id}:${hourBucket}`;
    await prisma.publicCheckDay.createMany({
      data: [{ day: agencyKey, count: 0 }],
      skipDuplicates: true,
    });
    const claimed = await prisma.publicCheckDay.updateMany({
      where: { day: agencyKey, count: { lt: 15 } },
      data: { count: { increment: 1 } },
    });
    if (claimed.count === 0) {
      return json({ ok: false, intent: "prospect_audit" as const, message: "Hourly prospecting limit reached (15/hr). Try again next hour." }, { status: 429 });
    }

    try {
      const live = await checkLiveAiRank({
        query: keyword,
        brandOrDomain: rawDomain,
        engine: "perplexity",
      });
      return json({
        ok: true,
        intent: "prospect_audit" as const,
        prospectReport: {
          domain: rawDomain,
          keyword,
          checkedAt: new Date().toISOString(),
          yourRank: live.yourRank,
          engineLabel: live.engineLabel,
          summary: live.summary,
          rawAnswer: live.rawAnswer,
          citations: live.citations,
          topResults: live.topResults.slice(0, 5),
          competitorGaps: live.competitorGaps.slice(0, 4),
        },
      });
    } catch (err) {
      await prisma.publicCheckDay
        .updateMany({ where: { day: agencyKey, count: { gt: 0 } }, data: { count: { decrement: 1 } } })
        .catch(() => {});
      console.error("[/agency] prospect_audit failed:", err);
      return json({ ok: false, intent: "prospect_audit" as const, message: "Live AI engine temporarily unavailable. Please retry." }, { status: 503 });
    }
  }

  return json({ ok: false, message: "Unsupported action" }, { status: 400 });
};

export default function AgencyPortal() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const submittingIntent = String(navigation.formData?.get("intent") || "");
  const [onlyAlerts, setOnlyAlerts] = useState(false);
  const [showBranding, setShowBranding] = useState(false);

  if (!data.authorized) {
    return (
      <div style={{ fontFamily: "system-ui, sans-serif", padding: 48, maxWidth: 420, margin: "60px auto" }}>
        <h2 style={{ marginBottom: 8 }}>🏢 RankPulse Agency Portal</h2>
        <p style={{ color: "#64748b", fontSize: 13, marginBottom: 16 }}>
          Multi-store AI Price Error Guard &amp; white-label client audit reports for Shopify agencies. Enter your Agency Key to sign in:
        </p>
        {actionData && "message" in actionData && actionData.message && (
          <div style={{ color: "#991b1b", background: "#fef2f2", padding: "8px 10px", borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
            {actionData.message}
          </div>
        )}
        <Form method="post" action="/agency" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input type="hidden" name="intent" value="login" />
          <input
            type="password"
            name="apiKey"
            placeholder="Enter your Agency Key (rpa_...)"
            required
            style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 }}
          />
          <button
            type="submit"
            style={{ padding: "10px 14px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            Sign In to Agency Portal
          </button>
        </Form>
      </div>
    );
  }

  const { agency, stores, reportShop, reportAlerts, reportRanks, reportTrafficSummary, generatedAt } = data;

  // 专业级白标可打印 PDF 客户审计报告视图
  if (reportShop) {
    const storeInfo = stores.find((s) => s.shop === reportShop);
    const openCount = storeInfo?.openAlerts ?? 0;
    const closedCount = reportAlerts.filter((a) => a.fixed).length;
    const totalSkus = storeInfo?.totalProducts ?? 0;
    const optSkus = storeInfo?.optimizedProducts ?? 0;
    const coveragePct = totalSkus > 0 ? Math.round((optSkus / totalSkus) * 100) : 0;
    const riskLevel =
      openCount >= 3 ? "HIGH RISK" : openCount > 0 ? "ATTENTION NEEDED" : "HEALTHY";
    const riskColor =
      openCount >= 3 ? "#dc2626" : openCount > 0 ? "#d97706" : "#059669";
    const riskBg =
      openCount >= 3 ? "#fef2f2" : openCount > 0 ? "#fffbeb" : "#ecfdf5";

    return (
      <div style={{ fontFamily: "system-ui, -apple-system, 'Segoe UI', sans-serif", background: "#f1f5f9", minHeight: "100vh", padding: "24px 16px", color: "#0f172a" }}>
        <style>{`
          @media print {
            body { background: #fff !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
            .no-print { display: none !important; }
            .report-sheet { box-shadow: none !important; margin: 0 !important; padding: 16px !important; max-width: 100% !important; }
            .avoid-break { break-inside: avoid; page-break-inside: avoid; }
          }
        `}</style>

        {/* 顶部悬浮操作条（打印时自动隐藏） */}
        <div className="no-print" style={{ maxWidth: 920, margin: "0 auto 16px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
          <a
            href="/agency"
            style={{ padding: "8px 14px", borderRadius: 8, background: "#fff", border: "1px solid #cbd5e1", color: "#0f172a", textDecoration: "none", fontSize: 13, fontWeight: 600 }}
          >
            ← Back to All Stores
          </a>
          <button
            type="button"
            onClick={() => window.print()}
            style={{ padding: "9px 18px", borderRadius: 8, border: "none", background: "linear-gradient(135deg, #4f46e5, #0ea5e9)", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer", boxShadow: "0 4px 12px rgba(79,70,229,0.25)" }}
          >
            🖨 Print / Save White-Label PDF Report
          </button>
        </div>

        <div
          className="report-sheet"
          style={{
            maxWidth: 920,
            margin: "0 auto",
            background: "#fff",
            borderRadius: 16,
            boxShadow: "0 12px 40px rgba(15, 23, 42, 0.08)",
            overflow: "hidden",
          }}
        >
          {/* 1. 深色商务页眉 */}
          <div style={{ background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)", color: "#f8fafc", padding: "32px 36px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
              {agency.brandLogoUrl ? (
                <img src={agency.brandLogoUrl} alt={agency.name} style={{ height: 42, maxWidth: 160, objectFit: "contain", background: "#fff", padding: 4, borderRadius: 8 }} />
              ) : (
                <div style={{ width: 42, height: 42, borderRadius: 10, background: "linear-gradient(135deg, #6366f1, #38bdf8)", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900, fontSize: 20 }}>
                  {agency.name.slice(0, 1).toUpperCase()}
                </div>
              )}
              <div>
                <div style={{ fontSize: 22, fontWeight: 900, letterSpacing: "-0.02em" }}>{agency.name}</div>
                <div style={{ fontSize: 13, color: "#94a3b8", marginTop: 2 }}>
                  AI Price Accuracy &amp; Generative Search Audit Report
                </div>
              </div>
            </div>
            <div style={{ textAlign: "right", fontSize: 12, color: "#cbd5e1", lineHeight: 1.7 }}>
              <div><strong>Client Store:</strong> {storeInfo?.primaryDomain || reportShop}</div>
              <div><strong>Report Date:</strong> {generatedAt.slice(0, 10)} (UTC)</div>
              <div>
                <span style={{ display: "inline-block", marginTop: 4, padding: "2px 10px", borderRadius: 999, fontWeight: 800, fontSize: 11, background: riskBg, color: riskColor }}>
                  STATUS: {riskLevel}
                </span>
              </div>
            </div>
          </div>

          <div style={{ padding: "28px 36px 36px", display: "flex", flexDirection: "column", gap: 28 }}>
            {/* 2. Executive Summary */}
            <div className="avoid-break" style={{ background: "#f8fafc", border: "1px solid #e2e8f0", borderRadius: 12, padding: "16px 20px" }}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "#4f46e5", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>
                Executive Summary
              </div>
              <p style={{ margin: 0, fontSize: 14, color: "#334155", lineHeight: 1.65 }}>
                This live audit evaluates how AI shopping engines (Perplexity &amp; ChatGPT) currently quote prices,
                currencies, and recommendations for <strong>{storeInfo?.primaryDomain || reportShop}</strong>.{" "}
                {openCount > 0 ? (
                  <>
                    We identified <strong style={{ color: "#dc2626" }}>{openCount} active price/currency discrepancy alert(s)</strong>{" "}
                    that require immediate structured JSON-LD remediation to prevent lost high-intent orders.
                  </>
                ) : (
                  <>
                    There are currently <strong style={{ color: "#059669" }}>0 open price discrepancies</strong> across
                    monitored SKUs, with <strong>{closedCount} historical alert(s)</strong> verified closed.
                  </>
                )}
              </p>
            </div>

            {/* 3. 四维核心指标卡 */}
            <div className="avoid-break" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 }}>
              <div style={{ padding: 16, borderRadius: 12, border: "1px solid #e2e8f0", background: openCount > 0 ? "#fef2f2" : "#ecfdf5" }}>
                <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>Open Price/Currency Alerts</div>
                <div style={{ fontSize: 28, fontWeight: 900, color: openCount > 0 ? "#dc2626" : "#059669", marginTop: 4 }}>{openCount}</div>
                <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>{closedCount} verified closed</div>
              </div>
              <div style={{ padding: 16, borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff" }}>
                <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>GEO Schema Coverage</div>
                <div style={{ fontSize: 28, fontWeight: 900, color: "#0f172a", marginTop: 4 }}>{coveragePct}%</div>
                <div style={{ height: 6, background: "#e2e8f0", borderRadius: 999, marginTop: 6, overflow: "hidden" }}>
                  <div style={{ width: `${coveragePct}%`, height: "100%", background: "#4f46e5" }} />
                </div>
                <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>{optSkus} / {totalSkus} SKUs grounded</div>
              </div>
              <div style={{ padding: 16, borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff" }}>
                <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>Avg GEO Readiness</div>
                <div style={{ fontSize: 28, fontWeight: 900, color: "#0f172a", marginTop: 4 }}>{storeInfo?.avgScore ?? 0}<span style={{ fontSize: 14, color: "#94a3b8" }}>/100</span></div>
                <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>App-owned $app:geo schema</div>
              </div>
              <div style={{ padding: 16, borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff" }}>
                <div style={{ fontSize: 12, color: "#64748b", fontWeight: 600 }}>Live AI Visibility Checks</div>
                <div style={{ fontSize: 28, fontWeight: 900, color: "#0284c7", marginTop: 4 }}>
                  {reportRanks.filter((r) => r.rank !== null).length}
                  <span style={{ fontSize: 14, color: "#94a3b8" }}>/{reportRanks.length}</span>
                </div>
                <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
                  Recent queries mentioning store
                </div>
              </div>
            </div>

            {/* 4. 价格与事实错报证据详情 */}
            <div>
              <h3 style={{ margin: "0 0 12px", fontSize: 16, borderBottom: "1px solid #e2e8f0", paddingBottom: 8 }}>
                1. Live AI Price &amp; Currency Discrepancy Evidence
              </h3>
              {reportAlerts.length === 0 ? (
                <div style={{ padding: 16, borderRadius: 10, background: "#f8fafc", color: "#64748b", fontSize: 13 }}>
                  No price or currency discrepancies recorded for this store yet.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                  {reportAlerts.map((a) => (
                    <div
                      key={a.id}
                      className="avoid-break"
                      style={{
                        border: a.fixed ? "1px solid #e2e8f0" : "1px solid #fecaca",
                        background: a.fixed ? "#f8fafc" : "#fff",
                        borderRadius: 10,
                        padding: "14px 16px",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 8 }}>
                        <div style={{ fontWeight: 700, fontSize: 14 }}>
                          {a.productTitle}{" "}
                          <span style={{ fontSize: 11, fontWeight: 600, color: "#64748b", background: "#f1f5f9", padding: "2px 6px", borderRadius: 4 }}>
                            {a.engine} · {a.errorType} · {a.createdAt.slice(0, 10)}
                          </span>
                        </div>
                        <span
                          style={{
                            padding: "2px 9px",
                            borderRadius: 999,
                            fontSize: 11,
                            fontWeight: 700,
                            background: a.fixed ? "#d1fae5" : "#fee2e2",
                            color: a.fixed ? "#065f46" : "#991b1b",
                          }}
                        >
                          {a.fixed ? "✓ Verified Closed" : "⚠ Open Discrepancy"}
                        </span>
                      </div>
                      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 13, marginBottom: a.rawAnswer ? 10 : 0 }}>
                        <span>Shopify Verified: <strong style={{ color: "#059669" }}>{a.verifiedValue}</strong></span>
                        <span>Live AI Quoted: <strong style={{ color: a.fixed ? "#475569" : "#dc2626" }}>{a.aiClaimedValue}</strong></span>
                      </div>
                      {a.rawAnswer && (
                        <div style={{ fontSize: 12, color: "#334155", background: "#f8fafc", borderLeft: "3px solid #6366f1", padding: "8px 12px", borderRadius: "0 6px 6px 0", lineHeight: 1.55 }}>
                          <strong>Verifiable Raw AI Answer:</strong> {a.rawAnswer.slice(0, 420)}
                          {a.rawAnswer.length > 420 ? "…" : ""}
                        </div>
                      )}
                      {a.citations.length > 0 && (
                        <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
                          {a.citations.map((u, i) => {
                            let host = `Source #${i + 1}`;
                            try {
                              host = new URL(u).hostname.replace(/^www\./, "");
                            } catch {
                              // ignore
                            }
                            return (
                              <a key={i} href={u} target="_blank" rel="noreferrer" style={{ fontSize: 11, color: "#0369a1", background: "#e0f2fe", padding: "2px 8px", borderRadius: 6, textDecoration: "none" }}>
                                {host} ↗
                              </a>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 5. 最新 AI 关键词可见度观测 */}
            {reportRanks.length > 0 && (
              <div className="avoid-break">
                <h3 style={{ margin: "0 0 12px", fontSize: 16, borderBottom: "1px solid #e2e8f0", paddingBottom: 8 }}>
                  2. Recent Live AI Search Visibility Observations
                </h3>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#475569" }}>
                      <th style={{ padding: "8px 10px" }}>Buyer Query</th>
                      <th style={{ padding: "8px 10px" }}>Engine</th>
                      <th style={{ padding: "8px 10px" }}>Observed Position</th>
                      <th style={{ padding: "8px 10px" }}>Top Recommended Brand</th>
                      <th style={{ padding: "8px 10px" }}>Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reportRanks.map((r) => (
                      <tr key={r.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "8px 10px", fontWeight: 600 }}>{r.keyword}</td>
                        <td style={{ padding: "8px 10px" }}>{r.engine}</td>
                        <td style={{ padding: "8px 10px", fontWeight: 700, color: r.rank ? "#059669" : "#dc2626" }}>
                          {r.rank ? `#${r.rank}` : "Not Mentioned"}
                        </td>
                        <td style={{ padding: "8px 10px", color: "#475569" }}>{r.topCompetitor || "—"}</td>
                        <td style={{ padding: "8px 10px", color: "#64748b", fontSize: 12 }}>{r.createdAt.slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* 6. 代理商行动计划 */}
            <div className="avoid-break" style={{ background: "#eef2ff", border: "1px solid #c7d2fe", borderRadius: 12, padding: "16px 20px" }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: "#312e81", marginBottom: 8 }}>
                Recommended Next-Step Action Plan
              </div>
              <ol style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "#334155", lineHeight: 1.75 }}>
                {openCount > 0 && (
                  <li>
                    <strong>Remediate {openCount} Open Price Alert(s):</strong> Apply 1-click grounded JSON-LD Offer updates
                    and re-run blind live audits once search crawlers refresh.
                  </li>
                )}
                {coveragePct < 100 && (
                  <li>
                    <strong>Expand Structured Coverage ({coveragePct}% → 100%):</strong> Publish verified Product + Offer +
                    FAQPage JSON-LD across the remaining {Math.max(0, totalSkus - optSkus)} SKU(s).
                  </li>
                )}
                <li>
                  <strong>Maintain Continuous Price Guard:</strong> Monitor high-ticket SKUs weekly on Perplexity &amp;
                  ChatGPT to catch outdated cached pricing before peak campaign traffic.
                </li>
              </ol>
            </div>

            {/* Footer */}
            <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: 14, display: "flex", justifyContent: "space-between", fontSize: 11, color: "#94a3b8" }}>
              <span>Prepared by {agency.name}</span>
              <span>Confidential Client Audit · {generatedAt.slice(0, 10)}</span>
            </div>
            {!agency.brandLogoUrl && (
              <div style={{ marginTop: 8, fontSize: 11, color: "#64748b" }}>
                Generated with RankPulse ·{" "}
                <a href="/check?utm_source=agency_report&utm_medium=pdf&utm_campaign=free_audit" style={{ color: "#5142c5", fontWeight: 600 }}>
                  Run a free AI visibility check →
                </a>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  const totalOpenAlerts = stores.reduce((sum, s) => sum + s.openAlerts, 0);
  const visibleStores = onlyAlerts ? stores.filter((s) => s.openAlerts > 0) : stores;
  const prospectReport =
    actionData && "prospectReport" in actionData ? actionData.prospectReport : null;

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", background: "#f8fafc", minHeight: "100vh", padding: "28px 32px", color: "#0f172a" }}>
      <style>{`
        @media print {
          body { background: #fff !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
          .no-print { display: none !important; }
          .avoid-break { break-inside: avoid; page-break-inside: avoid; }
        }
      `}</style>
      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="no-print" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {agency.brandLogoUrl ? (
              <img src={agency.brandLogoUrl} alt={agency.name} style={{ height: 36, maxWidth: 140, objectFit: "contain" }} />
            ) : (
              <div style={{ width: 36, height: 36, borderRadius: 8, background: "linear-gradient(135deg, #4f46e5, #0ea5e9)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontWeight: 900 }}>
                {agency.name.slice(0, 1).toUpperCase()}
              </div>
            )}
            <div>
              <h1 style={{ margin: 0, fontSize: 22 }}>{agency.name} — Multi-Store Price Error Guard</h1>
              <div style={{ fontSize: 13, color: "#64748b", marginTop: 2 }}>
                Managing {stores.length} Shopify client store(s) ·{" "}
                <strong style={{ color: totalOpenAlerts > 0 ? "#dc2626" : "#059669" }}>{totalOpenAlerts} open</strong>{" "}
                AI price/currency alert(s)
              </div>
            </div>
          </div>
          {data.isSuperAdmin ? (
            <a
              href="/admin"
              style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#4f46e5", fontSize: 12, fontWeight: 700, textDecoration: "none" }}
            >
              🛡 Admin HQ ↗
            </a>
          ) : (
            <button
              type="button"
              onClick={() => setShowBranding((v) => !v)}
              style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff", color: "#0f172a", fontSize: 12, fontWeight: 700, cursor: "pointer" }}
            >
              🎨 {showBranding ? "Hide Branding Settings" : "White-Label Branding"}
            </button>
          )}
        </div>

        {/* 白标品牌自助配置面板（Agency 账号可自定义名称与 HTTPS Logo） */}
        {showBranding && !data.isSuperAdmin && (
          <div className="no-print" style={{ background: "#fff", border: "1px solid #c7d2fe", borderRadius: 12, padding: 16 }}>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 10 }}>🎨 White-Label Report Branding</div>
            <Form method="post" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
              <input type="hidden" name="intent" value="save_branding" />
              <input
                type="text"
                name="name"
                defaultValue={agency.name}
                placeholder="Your Agency Name"
                required
                style={{ flex: "1 1 200px", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
              />
              <input
                type="url"
                name="brandLogoUrl"
                defaultValue={agency.brandLogoUrl}
                placeholder="Logo URL (https://youragency.com/logo.png)"
                style={{ flex: "2 1 300px", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
              />
              <button
                type="submit"
                disabled={isSubmitting}
                style={{ padding: "8px 16px", borderRadius: 8, border: "none", background: "#4f46e5", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
              >
                Save Branding
              </button>
            </Form>
          </div>
        )}

        {actionData && "message" in actionData && actionData.message && (
          <div
            className="no-print"
            style={{
              padding: "10px 14px",
              borderRadius: 10,
              background: actionData.ok ? "#ecfdf5" : "#fef2f2",
              border: actionData.ok ? "1px solid #a7f3d0" : "1px solid #fecaca",
              color: actionData.ok ? "#065f46" : "#991b1b",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {actionData.ok ? "✓ " : "⚠ "}
            {actionData.message}
          </div>
        )}

        {/* 售前谈单体检器（Prospecting Mode：无需对方装 App，输入域名 10 秒出白标 PDF 谈单报告） */}
        <div className="no-print" style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 18 }}>
          <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 4 }}>
            🚀 Prospect Audit Generator (Win New Clients Without Installing the App)
          </div>
          <div style={{ fontSize: 12, color: "#64748b", marginBottom: 12 }}>
            Enter any prospective Shopify brand&apos;s domain and a buyer query to generate a white-label Perplexity visibility &amp; gap report you can print as PDF for sales pitches.
          </div>
          <Form method="post" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <input type="hidden" name="intent" value="prospect_audit" />
            <input
              type="text"
              name="prospectDomain"
              placeholder="Prospect domain (e.g. allbirds.com)"
              required
              style={{ flex: "1 1 200px", padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
            />
            <input
              type="text"
              name="prospectKeyword"
              placeholder="Buyer query (e.g. best minimalist running shoes under $150)"
              required
              style={{ flex: "2 1 300px", padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
            />
            <button
              type="submit"
              disabled={isSubmitting}
              style={{ padding: "9px 16px", borderRadius: 8, border: "none", background: "linear-gradient(135deg, #4f46e5, #0ea5e9)", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
            >
              {isSubmitting && submittingIntent === "prospect_audit"
                ? "Running Live Audit..."
                : "Generate White-Label Prospect Audit →"}
            </button>
          </Form>
        </div>

        {/* 售前体检白标可打印报告卡片 */}
        {prospectReport && (
          <div className="avoid-break" style={{ background: "#fff", border: "2px solid #4f46e5", borderRadius: 14, overflow: "hidden" }}>
            <div style={{ background: "linear-gradient(135deg, #0f172a, #312e81)", color: "#fff", padding: "18px 22px", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
              <div>
                <div style={{ fontSize: 11, color: "#a5b4fc", fontWeight: 700, textTransform: "uppercase" }}>
                  {agency.name} · Prospect AI Visibility Pitch Report
                </div>
                <div style={{ fontSize: 18, fontWeight: 900, marginTop: 2 }}>
                  {prospectReport.domain} — &ldquo;{prospectReport.keyword}&rdquo;
                </div>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <span style={{ padding: "4px 12px", borderRadius: 999, fontSize: 12, fontWeight: 800, background: prospectReport.yourRank ? "#10b981" : "#ef4444", color: "#fff" }}>
                  {prospectReport.yourRank ? `Position #${prospectReport.yourRank}` : "Not Mentioned in Top Results"}
                </span>
                <button
                  type="button"
                  className="no-print"
                  onClick={() => window.print()}
                  style={{ padding: "6px 12px", borderRadius: 8, border: "none", background: "#fff", color: "#0f172a", fontWeight: 700, fontSize: 12, cursor: "pointer" }}
                >
                  🖨 Print / Save PDF
                </button>
              </div>
            </div>
            <div style={{ padding: "18px 22px", display: "flex", flexDirection: "column", gap: 14, fontSize: 13 }}>
              {prospectReport.summary && (
                <div style={{ background: "#f8fafc", padding: "10px 14px", borderRadius: 8, borderLeft: "3px solid #6366f1", color: "#334155" }}>
                  <strong>Live Observation ({prospectReport.engineLabel}):</strong> {prospectReport.summary}
                </div>
              )}
              <div>
                <div style={{ fontWeight: 700, marginBottom: 6 }}>Top Brands Winning This Prompt:</div>
                <div style={{ display: "grid", gap: 6 }}>
                  {prospectReport.topResults.slice(0, 3).map((b) => (
                    <div key={b.rank} style={{ padding: "8px 10px", borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
                      <strong>#{b.rank} {b.brand}</strong> — <span style={{ color: "#475569" }}>{b.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
              {prospectReport.competitorGaps.length > 0 && (
                <div>
                  <div style={{ fontWeight: 700, marginBottom: 4 }}>Model-Inferred Signal Gaps (Pitch Talking Points):</div>
                  <ul style={{ margin: 0, paddingLeft: 18, color: "#475569", lineHeight: 1.65 }}>
                    {prospectReport.competitorGaps.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
              )}
              <div style={{ borderTop: "1px solid #e2e8f0", paddingTop: 10, fontSize: 11, color: "#64748b" }}>
                Generated with RankPulse ·{" "}
                <a href="/check?utm_source=prospect_audit&utm_medium=report&utm_campaign=free_audit" style={{ color: "#5142c5", fontWeight: 600 }}>
                  Run a free AI visibility check →
                </a>
              </div>
            </div>
          </div>
        )}

        {/* Agency 按店铺数阶梯计费与扩容条 */}
        <div
          className="no-print"
          style={{
            background: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%)",
            color: "#f8fafc",
            borderRadius: 12,
            padding: "16px 20px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 14, fontWeight: 800 }}>
              💼 Agency Tier: {agency.tier} · Active Seats: {stores.length} / {agency.maxStores >= 999 ? "Unlimited" : agency.maxStores} Store(s)
            </div>
            <div style={{ fontSize: 12, color: "#cbd5e1", marginTop: 4 }}>
              Starter ($99/mo · up to 5 stores) · Growth ($199/mo · up to 15 stores) · Unlimited ($299/mo · unlimited stores &amp; custom domain)
            </div>
          </div>
          <a
            href="mailto:fly070418@gmail.com?subject=RankPulse%20Agency%20Plan%20Upgrade"
            style={{
              padding: "8px 14px",
              borderRadius: 8,
              background: "#38bdf8",
              color: "#0f172a",
              fontSize: 12,
              fontWeight: 800,
              textDecoration: "none",
            }}
          >
            Request Upgrade / Add Store Seats →
          </a>
        </div>

        <div className="no-print" style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflowX: "auto" }}>
          <div style={{ padding: "12px 14px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontWeight: 700, fontSize: 14 }}>Client Stores ({visibleStores.length})</div>
            <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#475569", cursor: "pointer" }}>
              <input type="checkbox" checked={onlyAlerts} onChange={(e) => setOnlyAlerts(e.target.checked)} />
              <span>Only show stores with open price alerts</span>
            </label>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#475569" }}>
                <th style={{ padding: "12px 14px" }}>Client Store</th>
                <th style={{ padding: "12px 14px" }}>Plan</th>
                <th style={{ padding: "12px 14px" }}>Open Price Alerts</th>
                <th style={{ padding: "12px 14px" }}>Tracked SKUs</th>
                <th style={{ padding: "12px 14px" }}>Avg GEO Score</th>
                <th style={{ padding: "12px 14px" }}>White-Label Report</th>
              </tr>
            </thead>
            <tbody>
              {visibleStores.map((s) => (
                <tr key={s.shop} style={{ borderTop: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "12px 14px", fontWeight: 600 }}>
                    <div>{s.primaryDomain}</div>
                    <div style={{ fontSize: 11, color: "#94a3b8" }}>{s.shop}</div>
                  </td>
                  <td style={{ padding: "12px 14px" }}>{s.plan}</td>
                  <td style={{ padding: "12px 14px" }}>
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: 999,
                        fontSize: 11,
                        fontWeight: 700,
                        background: s.openAlerts > 0 ? "#fef2f2" : "#ecfdf5",
                        color: s.openAlerts > 0 ? "#b91c1c" : "#065f46",
                      }}
                    >
                      {s.openAlerts > 0 ? `⚠ ${s.openAlerts} Open` : "✓ 0 Open"}
                    </span>
                  </td>
                  <td style={{ padding: "12px 14px" }}>{s.totalProducts}</td>
                  <td style={{ padding: "12px 14px" }}>{s.avgScore}/100</td>
                  <td style={{ padding: "12px 14px" }}>
                    <a
                      href={`/agency?reportShop=${encodeURIComponent(s.shop)}`}
                      style={{
                        padding: "5px 10px",
                        borderRadius: 6,
                        background: "#0f172a",
                        color: "#fff",
                        fontSize: 12,
                        fontWeight: 600,
                        textDecoration: "none",
                      }}
                    >
                      📄 Export PDF Report
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = () => privatePageHeaders();
