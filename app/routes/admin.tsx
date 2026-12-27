import { getUniqueCheckStats, recentPublicTotals } from "../services/acquisition.server";
import { merchantFunnel, planCosts } from "../services/merchant-metrics";
import { randomBytes } from "node:crypto";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, useActionData, useLoaderData } from "@remix-run/react";
import { PrismaClient } from "@prisma/client";
import prisma from "../db.server";
import { getTrustedClientIp } from "../services/check.server";
import { adminSessionToken, agencyApiKeyHash, checkBypassToken, isAdminAuthorized, safeEqualText } from "../services/auth-tokens.server";
import { authLoginLimiter } from "../services/rate-limit.server";
import { privatePageHeaders } from "../services/security-headers.server";
import {
  isWhitelistedStagingShop,
  AI_QUERY_LIMITS,
  IMAGE_GEN_LIMITS,
  PLAN_LIMITS,
} from "../shopify.server";


export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (!isAdminAuthorized(request)) {
    return json({ authorized: false as const }, { status: 403 });
  }

  const isTestShop = (shop: string) => /geo-test-store|staging|test-store/i.test(shop);
  const [allShops, activeSessions] = await Promise.all([
    prisma.shopSettings.findMany({ orderBy: { updatedAt: "desc" } }),
    prisma.session.findMany({ select: { shop: true }, distinct: ["shop"] }).catch(() => []),
  ]);
  const activeShopSet = new Set(activeSessions.map((s) => s.shop).filter((s) => !isTestShop(s)));
  const shops = allShops.filter((s) => activeShopSet.has(s.shop));

  const [totalRanks, totalTraffic, totalAlerts, totalLeads, activeInstalls, leads, agencies] = await Promise.all([
    prisma.rankHistory.count().catch(() => 0),
    prisma.aiTrafficEvent.count().catch(() => 0),
    prisma.hallucinationAlert.count().catch(() => 0),
    prisma.waitlistLead.count().catch(() => 0),
    prisma.session.count({ where: { isOnline: false } }).catch(() => 0),
    prisma.waitlistLead.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    }).catch(() => []),
    prisma.agencyAccount.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
    }).catch(() => []),
  ]);

  const totalTextOps = shops.reduce((s, x) => s + x.optimizedCount, 0);
  const totalImages = shops.reduce((s, x) => s + x.imageGenCount, 0);
  const totalQueries = shops.reduce((s, x) => s + x.aiQueryCount, 0);
  const paidShops = shops.filter((s) => s.plan !== "FREE").length;

  const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const [products, today, usage, jobs] = await Promise.all([
    prisma.productGeoRecord.groupBy({ by: ["shop"], _max: { lastOptimizedAt: true } }),
    prisma.apiUsage.groupBy({ by: ["shop"], where: { day: new Date().toISOString().slice(0, 10) },
      _sum: { calls: true } }),
    prisma.apiUsage.groupBy({ by: ["shop"], where: { day: { gte: since } },
      _sum: { calls: true, costMicros: true, failures: true, unpriced: true } }),
    prisma.productJob.groupBy({ by: ["shop", "state"], where: { state: { not: "done" } }, _count: true }),
  ]);
  const checked = new Set(products.map(row => row.shop));
  const optimized = new Set(products.filter(row => row._max.lastOptimizedAt).map(row => row.shop));
  const todayCalls = new Map(today.map(row => [row.shop, row._sum.calls ?? 0]));
  const byShop = new Map(usage.map(row => [row.shop, row._sum]));
  const measured = shops.filter(s => !isWhitelistedStagingShop(s.shop));
  const totalCost = usage.reduce((v, row) => v + Number(row._sum.costMicros ?? 0), 0) / 1e6;

  // 实时查询 OpenRouter / DeepSeek 剩余余额（3s 超时，失败不影响后台打开）
  type OpenRouterBal = { remainingUsd: number; totalCreditsUsd: number; totalUsageUsd: number };
  type DeepSeekBal = { balance: string; currency: string };
  const orKey = (process.env.OPENROUTER_API_KEY || "").trim();
  const dsKey = (process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || "").trim();
  const seedreamConfigured = Boolean((process.env.SEEDREAM_API_KEY || process.env.VOLC_API_KEY || process.env.ARK_API_KEY || "").trim());

  const [openrouterBalance, deepseekBalance] = await Promise.all([
    orKey
      ? fetch("https://openrouter.ai/api/v1/credits", {
          headers: { Authorization: `Bearer ${orKey}` },
          signal: AbortSignal.timeout(3000),
        })
          .then(async (res): Promise<OpenRouterBal | null> => {
            if (!res.ok) return null;
            const body = (await res.json()) as { data?: { total_credits?: number; total_usage?: number } };
            const totalCreditsUsd = Number(body.data?.total_credits ?? 0);
            const totalUsageUsd = Number(body.data?.total_usage ?? 0);
            return {
              totalCreditsUsd,
              totalUsageUsd,
              remainingUsd: Math.max(0, totalCreditsUsd - totalUsageUsd),
            };
          })
          .catch(() => null)
      : Promise.resolve(null),
    dsKey
      ? fetch("https://api.deepseek.com/user/balance", {
          headers: { Authorization: `Bearer ${dsKey}` },
          signal: AbortSignal.timeout(3000),
        })
          .then(async (res): Promise<DeepSeekBal | null> => {
            if (!res.ok) return null;
            const body = (await res.json()) as { balance_infos?: Array<{ total_balance?: string; currency?: string }> };
            const info = body.balance_infos?.[0];
            if (!info?.total_balance) return null;
            return {
              balance: info.total_balance,
              currency: info.currency || "CNY",
            };
          })
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  const unpriced = usage.reduce((v, row) => v + (row._sum.unpriced ?? 0), 0);
  const jobCounts = new Map(jobs.map(row => [row.shop + ":" + row.state, row._count]));

  const prodUrl = process.env.PROD_DATABASE_URL?.trim();
  let prodStats: { totalShops: number; activeInstalls: number; paidShops: number; planBreakdown: Record<string, number> } | null = null;
  if (prodUrl) {
    const prodPrisma = new PrismaClient({ datasources: { db: { url: prodUrl } } });
    try {
      const [grouped, prodActive] = await Promise.all([
        prodPrisma.shopSettings.groupBy({ by: ["plan"], _count: true }),
        prodPrisma.session.count({ where: { isOnline: false } }),
      ]);
      const planBreakdown: Record<string, number> = { FREE: 0, STARTER: 0, PRO: 0, SCALE: 0 };
      let totalShops = 0;
      let paidShops = 0;
      for (const row of grouped) {
        planBreakdown[row.plan] = row._count;
        totalShops += row._count;
        if (row.plan !== "FREE") paidShops += row._count;
      }
      prodStats = { totalShops, activeInstalls: prodActive, paidShops, planBreakdown };
    } catch {
      prodStats = null;
    } finally {
      await prodPrisma.$disconnect().catch(() => {});
    }
  }

  return json({
    authorized: true as const,
    summary: {
      prodStats,
      acquisition: await recentPublicTotals().catch(() => null),
      uniqueCheckStats: await getUniqueCheckStats().catch(() => null),
      funnel: merchantFunnel(measured),
      costs: planCosts(measured, byShop),
      totalShops: shops.length,
      activeInstalls,
      planBreakdown: {
        FREE: shops.filter(s => s.plan === "FREE").length,
        STARTER: shops.filter(s => s.plan === "STARTER").length,
        PRO: shops.filter(s => s.plan === "PRO").length,
        SCALE: shops.filter(s => s.plan === "SCALE").length,
      },
      checked: shops.filter(s => checked.has(s.shop)).length,
      optimized: shops.filter(s => optimized.has(s.shop)).length,
      optimizedPaid: shops.filter(s => optimized.has(s.shop) && s.plan !== "FREE").length,
      dailyCap: process.env.RP_DAILY_AI_REQUESTS?.trim() || "未启用",
      paidShops,
      totalTextOps,
      totalImages,
      totalQueries,
      totalRanks,
      totalTraffic,
      totalAlerts,
      totalLeads,
      totalCost,
      unpriced,
      openrouterBalance,
      deepseekBalance,
      seedreamConfigured,
    },
    leads: leads.map((l) => ({
      id: l.id,
      email: l.email,
      storeDomain: l.storeDomain,
      keyword: l.keyword,
      lastRank: l.lastRank,
      createdAt: l.createdAt.toISOString(),
    })),
    agencies: agencies.map((a) => ({
      id: a.id,
      name: a.name,
      apiKeyMasked: `${a.apiKey.slice(0, 6)}••••${a.apiKey.slice(-4)}`,
      shopsJson: a.shopsJson,
      createdAt: a.createdAt.toISOString(),
    })),
    shops: shops.map((s) => ({
      shop: s.shop,
      plan: s.plan,
      apiCalls: byShop.get(s.shop)?.calls ?? 0,
      apiFailures: byShop.get(s.shop)?.failures ?? 0,
      apiUnpriced: byShop.get(s.shop)?.unpriced ?? 0,
      todayCalls: todayCalls.get(s.shop) ?? 0,
      apiCost: Number(byShop.get(s.shop)?.costMicros ?? 0) / 1e6,
      backlog: (jobCounts.get(s.shop + ":pending") ?? 0) + (jobCounts.get(s.shop + ":running") ?? 0),
      failedJobs: jobCounts.get(s.shop + ":failed") ?? 0,
      optimizedCount: s.optimizedCount,
      optimizedLimit: PLAN_LIMITS[s.plan] ?? 5,
      imageGenCount: s.imageGenCount,
      imageGenLimit: (IMAGE_GEN_LIMITS[s.plan] ?? 4) + s.extraImageCredits,
      aiQueryCount: s.aiQueryCount,
      aiQueryLimit: AI_QUERY_LIMITS[s.plan] ?? 5,
      extraImageCredits: s.extraImageCredits,
      updatedAt: s.updatedAt.toISOString(),
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");

  if (intent === "login") {
    const secret = (process.env.ADMIN_SECRET || "").trim();
    const inputKey = String(fd.get("secret") || "").trim();
    const loginIp = getTrustedClientIp(request);
    const limit = authLoginLimiter.consume(`admin-login:${loginIp}`, 10, 10 * 60 * 1000);
    if (!limit.allowed) {
      await new Promise((r) => setTimeout(r, 400));
      return json(
        { ok: false, message: "登录尝试过于频繁，请稍后再试" },
        { status: 429, headers: { "Retry-After": String(limit.retryAfterSeconds) } }
      );
    }
    if (secret.length >= 8 && safeEqualText(inputKey, secret)) {
      const token = adminSessionToken(secret);
      const bypassToken = checkBypassToken(secret);
      const isHttps = new URL(request.url).protocol === "https:";
      const headers = new Headers();
      headers.append(
        "Set-Cookie",
        `rp_admin_token=${encodeURIComponent(token)}; Path=/admin; HttpOnly; SameSite=Lax;${isHttps ? " Secure;" : ""} Max-Age=86400`
      );
      headers.append(
        "Set-Cookie",
        `rp_check_bypass=${encodeURIComponent(bypassToken)}; Path=/check; HttpOnly; SameSite=Lax;${isHttps ? " Secure;" : ""} Max-Age=604800`
      );
      return redirect("/admin", { headers });
    }
    // 失败延迟 800ms 防止暴力猜解密钥
    await new Promise((r) => setTimeout(r, 800));
    return json({ ok: false, message: "密钥无效或服务端未配置 ADMIN_SECRET" }, { status: 403 });
  }

  if (!isAdminAuthorized(request)) {
    return json({ ok: false, message: "Forbidden" }, { status: 403 });
  }
  if (intent === "create_agency") {
    const name = String(fd.get("agencyName") || "").trim().slice(0, 80) || "Partner Agency";
    const tierRaw = String(fd.get("agencyTier") || "STARTER").toUpperCase();
    const tier = tierRaw === "UNLIMITED" ? "UNLIMITED" : tierRaw === "GROWTH" ? "GROWTH" : "STARTER";
    const maxStores = tier === "UNLIMITED" ? 999 : tier === "GROWTH" ? 15 : 5;
    const shopsRaw = String(fd.get("agencyShops") || "");
    const rawItems = shopsRaw
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const shopsList: string[] = [];
    const droppedItems: string[] = [];
    for (const item of rawItems) {
      const normalized = item
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "")
        .replace(/^www\./i, "")
        .toLowerCase();
      if (/^[a-z0-9.-]+\.[a-z]{2,}$/.test(normalized)) {
        if (!shopsList.includes(normalized)) shopsList.push(normalized);
      } else {
        droppedItems.push(item);
      }
    }
    if (shopsList.length > maxStores) {
      return json(
        {
          ok: false,
          message: `当前选择 ${tier} 档位最多允许绑定 ${maxStores} 家店铺（您提交了 ${shopsList.length} 家），请选择更高档位或精简列表`,
        },
        { status: 400 }
      );
    }
    const rawKey = `rpa_${randomBytes(16).toString("hex")}`;
    const keyHash = agencyApiKeyHash(rawKey);
    await prisma.agencyAccount.create({
      data: {
        name,
        apiKey: keyHash,
        tier,
        maxStores,
        shopsJson: JSON.stringify(shopsList),
      },
    });
    const dropNote =
      droppedItems.length > 0 ? `；以下无效域名已忽略：${droppedItems.join(", ")}` : "";
    return json({
      ok: true,
      message: `已创建 ${tier} 档 Agency 账号「${name}」（限 ${maxStores} 店），请立即复制一次性 Agency Key：${rawKey}（成功绑定 ${shopsList.length} 家店铺${dropNote}）`,
    });
  }

  if (intent === "delete_agency") {
    const agencyId = String(fd.get("agencyId") || "");
    if (agencyId) {
      await prisma.agencyAccount.delete({ where: { id: agencyId } }).catch(() => {});
    }
    return json({ ok: true, message: "已吊销并删除该 Agency 账号" });
  }

  const shop = String(fd.get("shop") || "");
  if (!shop) return json({ ok: false, message: "Missing shop" }, { status: 400 });

  if (intent === "reset_usage") {
    await prisma.shopSettings.update({
      where: { shop },
      data: {
        optimizedCount: 0,
        imageGenCount: 0,
        aiQueryCount: 0,
        quotaResetAt: new Date(),
      },
    });
    return json({ ok: true, message: `已重置 ${shop} 的全部用量计数器并更新重置时间` });
  }

  if (intent === "downgrade_free") {
    await prisma.shopSettings.update({
      where: { shop },
      data: { plan: "FREE" },
    });
    return json({ ok: true, message: `已将 ${shop} 降级为 FREE 限流` });
  }

  return json({ ok: false, message: "Unknown intent" }, { status: 400 });
};

export default function AdminDashboard() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  if (!data.authorized) {
    return (
      <div
        style={{
          fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif",
          minHeight: "100vh",
          background: "linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 400,
            background: "#ffffff",
            borderRadius: 16,
            padding: "32px 28px",
            boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "#0f172a",
                color: "#fff",
                fontSize: 18,
              }}
            >
              🛡
            </span>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, color: "#0f172a" }}>RankPulse 管理后台</h2>
              <div style={{ fontSize: 12, color: "#64748b" }}>风控与 AI 用量数据大盘</div>
            </div>
          </div>
          <p style={{ color: "#64748b", fontSize: 13, lineHeight: 1.5, margin: "14px 0 18px" }}>
            请输入服务端配置的 <code style={{ background: "#f1f5f9", padding: "2px 6px", borderRadius: 4, color: "#0f172a" }}>ADMIN_SECRET</code>（HttpOnly Cookie 鉴权，不经过 URL）。
          </p>
          {actionData?.message && (
            <div style={{ color: "#991b1b", background: "#fef2f2", border: "1px solid #fecaca", padding: "9px 12px", borderRadius: 8, fontSize: 12, marginBottom: 14 }}>
              {actionData.message}
            </div>
          )}
          <Form method="post" action="/admin" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <input type="hidden" name="intent" value="login" />
            <input
              type="password"
              name="secret"
              placeholder="输入 ADMIN_SECRET"
              required
              style={{
                padding: "11px 14px",
                borderRadius: 10,
                border: "1px solid #cbd5e1",
                fontSize: 14,
                outline: "none",
              }}
            />
            <button
              type="submit"
              style={{
                padding: "11px 14px",
                borderRadius: 10,
                border: "none",
                background: "#0f172a",
                color: "#fff",
                fontWeight: 700,
                fontSize: 14,
                cursor: "pointer",
              }}
            >
              进入数据大盘
            </button>
          </Form>
        </div>
      </div>
    );
  }

  const { summary, shops, leads, agencies } = data;
  const { funnel } = summary;
  const percent = (n: number, base: number) => (base ? ((100 * n) / base).toFixed(1) + "%" : "样本不足");
  const numStyle: React.CSSProperties = { fontVariantNumeric: "tabular-nums" };

  const cardStyle: React.CSSProperties = {
    background: "#ffffff",
    border: "1px solid #e2e8f0",
    borderRadius: 14,
    padding: "18px 20px",
    boxShadow: "0 1px 2px rgba(15,23,42,0.04)",
  };
  const sectionTitleStyle: React.CSSProperties = {
    fontSize: 15,
    fontWeight: 700,
    color: "#0f172a",
    margin: 0,
  };
  const thStyle: React.CSSProperties = {
    padding: "10px 14px",
    fontSize: 12,
    fontWeight: 600,
    color: "#475569",
    whiteSpace: "nowrap",
    borderBottom: "1px solid #e2e8f0",
    background: "#f8fafc",
  };
  const tdStyle: React.CSSProperties = {
    padding: "11px 14px",
    fontSize: 13,
    color: "#0f172a",
    borderBottom: "1px solid #f1f5f9",
    verticalAlign: "middle",
  };
  const planBadge = (plan: string) => {
    const map: Record<string, { bg: string; color: string }> = {
      SCALE: { bg: "#fef3c7", color: "#92400e" },
      PRO: { bg: "#ede9fe", color: "#5b21b6" },
      STARTER: { bg: "#d1fae5", color: "#065f46" },
      FREE: { bg: "#f1f5f9", color: "#475569" },
    };
    const st = map[plan] || map.FREE;
    return (
      <span
        style={{
          display: "inline-block",
          padding: "2px 9px",
          borderRadius: 999,
          fontSize: 11,
          fontWeight: 700,
          background: st.bg,
          color: st.color,
        }}
      >
        {plan}
      </span>
    );
  };
  const usageBar = (used: number, limit: number, color: string) => {
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    const danger = pct >= 90;
    return (
      <div style={{ minWidth: 96 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4, ...numStyle }}>
          <span style={{ fontWeight: 600, color: danger ? "#b91c1c" : "#0f172a" }}>{used}</span>
          <span style={{ color: "#94a3b8" }}>/ {limit}</span>
        </div>
        <div style={{ height: 5, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
          <div
            style={{
              width: `${pct}%`,
              height: "100%",
              background: danger ? "#ef4444" : color,
              borderRadius: 999,
            }}
          />
        </div>
      </div>
    );
  };

  const totalPlanShops = Math.max(
    1,
    summary.planBreakdown.FREE + summary.planBreakdown.STARTER + summary.planBreakdown.PRO + summary.planBreakdown.SCALE
  );
  const planSegments = [
    { key: "FREE", label: "Free", count: summary.planBreakdown.FREE, color: "#94a3b8" },
    { key: "STARTER", label: "Starter", count: summary.planBreakdown.STARTER, color: "#10b981" },
    { key: "PRO", label: "Pro", count: summary.planBreakdown.PRO, color: "#6366f1" },
    { key: "SCALE", label: "Scale", count: summary.planBreakdown.SCALE, color: "#f59e0b" },
  ];
  const funnelMax = Math.max(1, funnel.visits, funnel.audits, funnel.manual, funnel.subscriptions);
  const funnelSteps = [
    { label: "打开首页", count: funnel.visits, color: "#3b82f6" },
    { label: "完成商品诊断", count: funnel.audits, color: "#6366f1" },
    { label: "手动优化", count: funnel.manual, color: "#8b5cf6" },
    { label: "有效非测试订阅", count: funnel.subscriptions, color: "#10b981" },
  ];

  const orBal = summary.openrouterBalance;
  const orLow = orBal ? orBal.remainingUsd < 1 : false;

  return (
    <div
      style={{
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif",
        background: "#f1f5f9",
        minHeight: "100vh",
        color: "#0f172a",
        paddingBottom: 48,
      }}
    >
      {/* 顶部导航栏 */}
      <header
        style={{
          background: "#0f172a",
          color: "#ffffff",
          borderBottom: "1px solid #1e293b",
          position: "sticky",
          top: 0,
          zIndex: 20,
        }}
      >
        <div
          style={{
            maxWidth: 1320,
            margin: "0 auto",
            padding: "14px 24px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                background: "linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 16,
              }}
            >
              🛡
            </div>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em" }}>
                RankPulse 数据大盘
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8" }}>
                站长风控 · 获客漏斗 · AI 用量与成本监控
              </div>
            </div>
          </div>

          <nav style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {[
              { href: "#overview", label: "核心概览" },
              { href: "#acquisition", label: "获客与成本" },
              { href: "#shops", label: "商家监控" },
              { href: "#leads", label: "线索邮箱" },
              { href: "#agencies", label: "代理商" },
            ].map((item) => (
              <a
                key={item.href}
                href={item.href}
                style={{
                  color: "#cbd5e1",
                  fontSize: 12,
                  fontWeight: 500,
                  textDecoration: "none",
                  padding: "6px 10px",
                  borderRadius: 8,
                  background: "rgba(255,255,255,0.06)",
                }}
              >
                {item.label}
              </a>
            ))}
            <a
              href="/check"
              target="_blank"
              rel="noreferrer"
              style={{
                color: "#fff",
                fontSize: 12,
                fontWeight: 600,
                textDecoration: "none",
                padding: "6px 10px",
                borderRadius: 8,
                background: "#4f46e5",
                marginLeft: 4,
              }}
            >
              /check ↗
            </a>
            <a
              href="/agency"
              target="_blank"
              rel="noreferrer"
              style={{
                color: "#e2e8f0",
                fontSize: 12,
                fontWeight: 600,
                textDecoration: "none",
                padding: "6px 10px",
                borderRadius: 8,
                border: "1px solid #334155",
              }}
            >
              /agency ↗
            </a>
          </nav>
        </div>
      </header>

      <main
        style={{
          maxWidth: 1320,
          margin: "0 auto",
          padding: "22px 24px",
          display: "flex",
          flexDirection: "column",
          gap: 18,
        }}
      >
        {actionData?.message && (
          <div
            style={{
              padding: "12px 16px",
              borderRadius: 12,
              background: actionData.ok === false ? "#fef2f2" : "#ecfdf5",
              border: `1px solid ${actionData.ok === false ? "#fecaca" : "#a7f3d0"}`,
              color: actionData.ok === false ? "#991b1b" : "#065f46",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {actionData.ok === false ? "⚠ " : "✓ "}
            {actionData.message}
          </div>
        )}

        {/* 模型余额与算力状态栏 */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))",
            gap: 12,
          }}
        >
          <div style={{ ...cardStyle, borderLeft: "4px solid #f59e0b", padding: "14px 16px" }}>
            <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>近 30 天已计价成本估算</div>
            <div style={{ fontSize: 22, fontWeight: 800, color: "#0f172a", marginTop: 4, ...numStyle }}>
              ${summary.totalCost.toFixed(4)}
            </div>
            <div style={{ fontSize: 11, color: "#92400e", marginTop: 4, ...numStyle }}>
              未计价请求 {summary.unpriced} 次 · 日上限 {summary.dailyCap}
            </div>
          </div>

          <div
            style={{
              ...cardStyle,
              borderLeft: `4px solid ${orBal ? (orLow ? "#ef4444" : "#10b981") : "#94a3b8"}`,
              padding: "14px 16px",
            }}
          >
            <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>OpenRouter 余额</div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                color: orBal ? (orLow ? "#b91c1c" : "#047857") : "#64748b",
                marginTop: 4,
                ...numStyle,
              }}
            >
              {orBal ? `$${orBal.remainingUsd.toFixed(4)}` : "未配置"}
            </div>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 4, ...numStyle }}>
              {orBal
                ? `已用 $${orBal.totalUsageUsd.toFixed(2)} / 总额 $${orBal.totalCreditsUsd.toFixed(2)}`
                : "暂不可查询或未设置 KEY"}
            </div>
          </div>

          <div
            style={{
              ...cardStyle,
              borderLeft: `4px solid ${summary.deepseekBalance ? "#10b981" : "#94a3b8"}`,
              padding: "14px 16px",
            }}
          >
            <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>DeepSeek 余额</div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                color: summary.deepseekBalance ? "#047857" : "#64748b",
                marginTop: 4,
                ...numStyle,
              }}
            >
              {summary.deepseekBalance
                ? `${summary.deepseekBalance.balance} ${summary.deepseekBalance.currency}`
                : "未配置"}
            </div>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
              {summary.deepseekBalance ? "API 实时返回" : "暂不可查询或未设置 KEY"}
            </div>
          </div>

          <div
            style={{
              ...cardStyle,
              borderLeft: `4px solid ${summary.seedreamConfigured ? "#6366f1" : "#94a3b8"}`,
              padding: "14px 16px",
            }}
          >
            <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>Seedream 生图通道</div>
            <div
              style={{
                fontSize: 22,
                fontWeight: 800,
                color: summary.seedreamConfigured ? "#4338ca" : "#64748b",
                marginTop: 4,
              }}
            >
              {summary.seedreamConfigured ? "已配置" : "未配置"}
            </div>
            <div style={{ fontSize: 11, color: "#64748b", marginTop: 4 }}>
              {summary.seedreamConfigured ? "无公开余额接口，请查方舟控制台" : "未检测到 API Key"}
            </div>
          </div>
        </section>

        {/* 核心 KPI 卡片行 */}
        <section
          id="overview"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(175px, 1fr))",
            gap: 12,
          }}
        >
          {[
            { label: "累计店铺 / 付费订阅", value: `${summary.totalShops} / ${summary.paidShops}`, sub: `有效授权 ${summary.activeInstalls} 家` },
            { label: "/check 独立访客", value: summary.uniqueCheckStats ? summary.uniqueCheckStats.totalUniqueIps : "—", sub: summary.uniqueCheckStats ? `今日 +${summary.uniqueCheckStats.todayUniqueIps} (${summary.uniqueCheckStats.date})` : "1 IP = 1 人去重" },
            { label: "本期文字优化", value: summary.totalTextOps, sub: `有优化记录 ${summary.optimized} 家` },
            { label: "本期生图积分", value: summary.totalImages, sub: `有商品记录 ${summary.checked} 家` },
            { label: "本期 AI 联网查询", value: summary.totalQueries, sub: `AI 流量事件 ${summary.totalTraffic}` },
            { label: "历史排名 / 幻觉告警", value: `${summary.totalRanks} / ${summary.totalAlerts}`, sub: `Waitlist 线索 ${summary.totalLeads} 条` },
          ].map((k) => (
            <div key={k.label} style={{ ...cardStyle, padding: "14px 16px" }}>
              <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>{k.label}</div>
              <div style={{ fontSize: 24, fontWeight: 800, color: "#0f172a", marginTop: 6, letterSpacing: "-0.02em", ...numStyle }}>
                {k.value}
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 4, ...numStyle }}>{k.sub}</div>
            </div>
          ))}
        </section>

        {/* 双栏核心分析：安装套餐分布 + 漏斗留存 */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))",
            gap: 16,
          }}
        >
          {/* 左侧：安装与订阅概览 */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h2 style={sectionTitleStyle}>安装与套餐分布</h2>
              <span style={{ fontSize: 12, color: "#64748b", ...numStyle }}>
                优化店付费占比{" "}
                <strong style={{ color: "#0f172a" }}>
                  {summary.optimized ? ((100 * summary.optimizedPaid) / summary.optimized).toFixed(1) + "%" : "暂无"}
                </strong>
              </span>
            </div>

            {summary.prodStats && (
              <div
                style={{
                  background: "#eef2ff",
                  border: "1px solid #c7d2fe",
                  borderRadius: 10,
                  padding: "10px 12px",
                  fontSize: 12,
                  color: "#3730a3",
                  marginBottom: 14,
                  ...numStyle,
                }}
              >
                <strong>生产库（main）</strong>：累计 {summary.prodStats.totalShops} 家 · 有效授权{" "}
                {summary.prodStats.activeInstalls} 家 · 付费 {summary.prodStats.paidShops} 家（Starter{" "}
                {summary.prodStats.planBreakdown.STARTER} · Pro {summary.prodStats.planBreakdown.PRO} · Scale{" "}
                {summary.prodStats.planBreakdown.SCALE} · Free {summary.prodStats.planBreakdown.FREE}）
              </div>
            )}

            {/* 堆叠分布条 */}
            <div style={{ display: "flex", height: 14, borderRadius: 999, overflow: "hidden", background: "#f1f5f9", marginBottom: 14 }}>
              {planSegments.map((seg) =>
                seg.count > 0 ? (
                  <div
                    key={seg.key}
                    title={`${seg.label}: ${seg.count}`}
                    style={{
                      width: `${(seg.count / totalPlanShops) * 100}%`,
                      background: seg.color,
                    }}
                  />
                ) : null
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8, marginBottom: 14 }}>
              {planSegments.map((seg) => (
                <div
                  key={seg.key}
                  style={{
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    borderRadius: 10,
                    padding: "8px 10px",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#64748b" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 999, background: seg.color }} />
                    {seg.label}
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: "#0f172a", marginTop: 4, ...numStyle }}>
                    {seg.count}
                  </div>
                </div>
              ))}
            </div>

            <div style={{ display: "flex", gap: 16, fontSize: 12, color: "#475569", flexWrap: "wrap", ...numStyle }}>
              <span>有商品记录：<strong>{summary.checked}</strong> 家</span>
              <span>有优化记录：<strong>{summary.optimized}</strong> 家</span>
              <span>其中当前付费：<strong>{summary.optimizedPaid}</strong> 家</span>
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 10, lineHeight: 1.5 }}>
              按保留的商品记录和当前套餐统计，含自动优化及测试店，无法据此判断付费先后顺序。
            </div>
          </div>

          {/* 右侧：首次观测漏斗与回访 */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h2 style={sectionTitleStyle}>首次观测漏斗与回访</h2>
              <span style={{ fontSize: 11, color: "#64748b", ...numStyle }}>
                首页→订阅 <strong style={{ color: "#0f172a" }}>{percent(funnel.subscriptions, funnel.visits)}</strong>
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
              {funnelSteps.map((step) => {
                const widthPct = Math.max(2, Math.round((step.count / funnelMax) * 100));
                return (
                  <div key={step.label}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                      <span style={{ color: "#334155", fontWeight: 500 }}>{step.label}</span>
                      <span style={{ fontWeight: 700, color: "#0f172a", ...numStyle }}>{step.count}</span>
                    </div>
                    <div style={{ height: 10, background: "#f1f5f9", borderRadius: 999, overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${step.count > 0 ? widthPct : 0}%`,
                          height: "100%",
                          background: step.color,
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              <div style={{ fontSize: 12, background: "#f0fdf4", border: "1px solid #bbf7d0", color: "#166534", padding: "5px 10px", borderRadius: 8, ...numStyle }}>
                手动优化→订阅：<strong>{percent(funnel.subscriptions, funnel.manual)}</strong>
              </div>
              {funnel.retention.map((r) => (
                <div
                  key={r.day}
                  style={{
                    fontSize: 12,
                    background: "#f8fafc",
                    border: "1px solid #e2e8f0",
                    color: "#334155",
                    padding: "5px 10px",
                    borderRadius: 8,
                    ...numStyle,
                  }}
                >
                  D{r.day} 回访：<strong>{r.returned}/{r.eligible}</strong>（{percent(r.returned, r.eligible)}）
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", lineHeight: 1.5 }}>
              仅按上线后首次观测时间顺序统计，含已有店铺；订阅以 Shopify 返回的有效状态为准，回访按 UTC 自然日统计。
            </div>
          </div>
        </section>

        {/* 双栏：公开页获客 + 套餐 AI 成本 */}
        <section
          id="acquisition"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(460px, 1fr))",
            gap: 16,
          }}
        >
          <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={sectionTitleStyle}>公开页获客 · 近 30 UTC 日</h2>
              <span style={{ fontSize: 11, color: "#64748b" }}>按 utm_source 分组</span>
            </div>
            {summary.acquisition ? (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                  <thead>
                    <tr>
                      {["来源", "首页", "检测页", "完成", "新线索", "报告", "跳转"].map((label) => (
                        <th key={label} style={thStyle}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {summary.acquisition.map((row) => (
                      <tr key={row.source}>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{row.source}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.landing}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.checker}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.completed}</td>
                        <td style={{ ...tdStyle, fontWeight: 700, color: row.leads > 0 ? "#047857" : "#0f172a", ...numStyle }}>{row.leads}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.report}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.storeClicks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: 18, fontSize: 13, color: "#64748b" }}>统计暂不可用</div>
            )}
          </div>

          <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <h2 style={sectionTitleStyle}>按套餐估算 AI 成本（USD）</h2>
              <span style={{ fontSize: 11, color: "#64748b" }}>排除白名单测试店</span>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                <thead>
                  <tr>
                    {["套餐", "店铺数", "月标价合计", "已计价成本", "未计价", "标价减 AI 成本"].map((label) => (
                      <th key={label} style={thStyle}>{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summary.costs.map((row) => (
                    <tr key={row.plan}>
                      <td style={tdStyle}>{planBadge(row.plan)}</td>
                      <td style={{ ...tdStyle, ...numStyle }}>{row.count}</td>
                      <td style={{ ...tdStyle, ...numStyle }}>${row.list}</td>
                      <td style={{ ...tdStyle, ...numStyle }}>${row.cost.toFixed(4)}</td>
                      <td style={{ ...tdStyle, ...numStyle }}>{row.unpriced}</td>
                      <td style={{ ...tdStyle, fontWeight: 700, color: row.unpriced ? "#b45309" : "#047857", ...numStyle }}>
                        {row.unpriced ? "成本不完整" : `$${(row.list - row.cost).toFixed(4)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        {/* 商家监控与风控表 */}
        <section id="shops" style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "14px 18px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <h2 style={sectionTitleStyle}>商家监控与风控</h2>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>共 {shops.length} 家有效活跃商家（已过滤测试店）</div>
            </div>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
              <thead>
                <tr>
                  <th style={thStyle}>商家店铺</th>
                  <th style={thStyle}>套餐</th>
                  <th style={thStyle}>文字优化</th>
                  <th style={thStyle}>生图积分</th>
                  <th style={thStyle}>联网查询</th>
                  <th style={thStyle}>加购余额</th>
                  <th style={thStyle}>30 天请求 / 失败</th>
                  <th style={thStyle}>估算成本 / 未计价</th>
                  <th style={thStyle}>队列 / 失败</th>
                  <th style={thStyle}>操作</th>
                </tr>
              </thead>
              <tbody>
                {shops.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ ...tdStyle, textAlign: "center", color: "#94a3b8", padding: 28 }}>
                      暂无活跃商家记录
                    </td>
                  </tr>
                ) : (
                  shops.map((s) => (
                    <tr key={s.shop}>
                      <td style={{ ...tdStyle, fontWeight: 600, whiteSpace: "nowrap" }}>{s.shop}</td>
                      <td style={tdStyle}>{planBadge(s.plan)}</td>
                      <td style={tdStyle}>{usageBar(s.optimizedCount, s.optimizedLimit, "#3b82f6")}</td>
                      <td style={tdStyle}>{usageBar(s.imageGenCount, s.imageGenLimit, "#8b5cf6")}</td>
                      <td style={tdStyle}>{usageBar(s.aiQueryCount, s.aiQueryLimit, "#10b981")}</td>
                      <td style={{ ...tdStyle, ...numStyle }}>{s.extraImageCredits}</td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", ...numStyle }}>
                        {s.apiCalls} <span style={{ color: "#94a3b8", fontSize: 11 }}>(今 {s.todayCalls})</span> /{" "}
                        <span style={{ color: s.apiFailures > 0 ? "#dc2626" : "#64748b", fontWeight: s.apiFailures > 0 ? 700 : 400 }}>
                          {s.apiFailures}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", ...numStyle }}>
                        ${s.apiCost.toFixed(4)} / {s.apiUnpriced}
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", ...numStyle }}>
                        {s.backlog} /{" "}
                        <span style={{ color: s.failedJobs > 0 ? "#dc2626" : "#64748b", fontWeight: s.failedJobs > 0 ? 700 : 400 }}>
                          {s.failedJobs}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
                        <div style={{ display: "flex", gap: 6 }}>
                          <Form method="post">
                            <input type="hidden" name="shop" value={s.shop} />
                            <input type="hidden" name="intent" value="reset_usage" />
                            <button
                              type="submit"
                              style={{
                                padding: "4px 9px",
                                fontSize: 11,
                                fontWeight: 600,
                                borderRadius: 6,
                                border: "1px solid #cbd5e1",
                                background: "#fff",
                                color: "#334155",
                                cursor: "pointer",
                              }}
                            >
                              重置用量
                            </button>
                          </Form>
                          <Form method="post">
                            <input type="hidden" name="shop" value={s.shop} />
                            <input type="hidden" name="intent" value="downgrade_free" />
                            <button
                              type="submit"
                              style={{
                                padding: "4px 9px",
                                fontSize: 11,
                                fontWeight: 600,
                                borderRadius: 6,
                                border: "1px solid #fecaca",
                                background: "#fef2f2",
                                color: "#991b1b",
                                cursor: "pointer",
                              }}
                            >
                              降级限流
                            </button>
                          </Form>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Waitlist 线索邮箱 */}
        <section id="leads" style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
          <div style={{ padding: "14px 18px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h2 style={sectionTitleStyle}>📬 公网体检 (/check) 线索邮箱（最新 50 条）</h2>
            <a href="/check" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#4f46e5", fontWeight: 600, textDecoration: "none" }}>
              打开体检落地页 ↗
            </a>
          </div>
          {leads.length === 0 ? (
            <div style={{ padding: "24px 18px", fontSize: 13, color: "#64748b" }}>
              暂无 Waitlist 邮箱线索。把 <code>/check</code> 链接分享出去后，留邮箱的商家会实时出现在这里。
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>邮箱</th>
                    <th style={thStyle}>店铺域名</th>
                    <th style={thStyle}>检测关键词</th>
                    <th style={thStyle}>AI 排名</th>
                    <th style={thStyle}>提交时间</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((l) => (
                    <tr key={l.id}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{l.email}</td>
                      <td style={tdStyle}>{l.storeDomain}</td>
                      <td style={{ ...tdStyle, color: "#475569" }}>{l.keyword}</td>
                      <td style={tdStyle}>
                        {l.lastRank ? (
                          <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#d1fae5", color: "#065f46", ...numStyle }}>
                            #{l.lastRank}
                          </span>
                        ) : (
                          <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fef2f2", color: "#991b1b" }}>
                            未上榜
                          </span>
                        )}
                      </td>
                      <td style={{ ...tdStyle, color: "#64748b", fontSize: 12, whiteSpace: "nowrap", ...numStyle }}>
                        {l.createdAt.slice(0, 16).replace("T", " ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Agency 代理商账号管理 */}
        <section id="agencies" style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <h2 style={sectionTitleStyle}>🏢 Agency 代理商账号开通与分配</h2>
            <a href="/agency" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#4f46e5", fontWeight: 600, textDecoration: "none" }}>
              打开 Agency 面板 ↗
            </a>
          </div>
          <Form
            method="post"
            style={{
              display: "flex",
              gap: 10,
              flexWrap: "wrap",
              alignItems: "center",
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              borderRadius: 10,
              padding: 12,
              marginBottom: agencies.length > 0 ? 14 : 0,
            }}
          >
            <input type="hidden" name="intent" value="create_agency" />
            <input
              type="text"
              name="agencyName"
              placeholder="代理商名称（如 Acme Commerce Agency）"
              required
              style={{ flex: "1 1 200px", padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, background: "#fff" }}
            />
            <input
              type="text"
              name="agencyShops"
              placeholder="绑定店铺域名（逗号分隔，如 store1.myshopify.com）"
              required
              style={{ flex: "2 1 300px", padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, background: "#fff" }}
            />
            <select
              name="agencyTier"
              defaultValue="STARTER"
              style={{ padding: "9px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, background: "#fff" }}
            >
              <option value="STARTER">Starter ($99/mo · 5 店)</option>
              <option value="GROWTH">Growth ($199/mo · 15 店)</option>
              <option value="UNLIMITED">Unlimited ($299/mo · 不限)</option>
            </select>
            <button
              type="submit"
              style={{
                padding: "9px 16px",
                borderRadius: 8,
                border: "none",
                background: "#0f172a",
                color: "#fff",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              + 生成 Agency Key
            </button>
          </Form>

          {agencies.length > 0 && (
            <div style={{ overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: 10 }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>代理商</th>
                    <th style={thStyle}>Key（脱敏）</th>
                    <th style={thStyle}>绑定店铺</th>
                    <th style={thStyle}>创建时间</th>
                    <th style={thStyle}>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {agencies.map((a) => (
                    <tr key={a.id}>
                      <td style={{ ...tdStyle, fontWeight: 600 }}>{a.name}</td>
                      <td style={{ ...tdStyle, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12 }}>{a.apiKeyMasked}</td>
                      <td style={{ ...tdStyle, color: "#475569", fontSize: 12 }}>{a.shopsJson}</td>
                      <td style={{ ...tdStyle, color: "#64748b", fontSize: 12, ...numStyle }}>{a.createdAt.slice(0, 10)}</td>
                      <td style={tdStyle}>
                        <Form
                          method="post"
                          onSubmit={(e) => {
                            if (!window.confirm(`确认永久吊销并删除代理商「${a.name}」吗？删除后原 Key 将立即失效且无法找回。`)) {
                              e.preventDefault();
                            }
                          }}
                        >
                          <input type="hidden" name="intent" value="delete_agency" />
                          <input type="hidden" name="agencyId" value={a.id} />
                          <button
                            type="submit"
                            style={{
                              padding: "4px 10px",
                              fontSize: 11,
                              fontWeight: 600,
                              borderRadius: 6,
                              border: "1px solid #fecaca",
                              background: "#fef2f2",
                              color: "#991b1b",
                              cursor: "pointer",
                            }}
                          >
                            吊销
                          </button>
                        </Form>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export const headers: HeadersFunction = () => privatePageHeaders();
