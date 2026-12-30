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

  const prodUrl = process.env.PROD_DATABASE_URL?.trim();
  const shopDb = prodUrl
    ? new PrismaClient({ datasources: { db: { url: prodUrl } } })
    : prisma;

  const isTestShop = (shop: string) => /geo-test-store|staging|test-store/i.test(shop);
  let allShops, activeSessions, totalRanks, totalTraffic, totalAlerts, totalLeads, activeInstalls, leads, agencies, products, today, usage, jobs;
  try {
    [allShops, activeSessions] = await Promise.all([
      shopDb.shopSettings.findMany({ orderBy: { updatedAt: "desc" } }),
      shopDb.session.findMany({ select: { shop: true }, distinct: ["shop"] }).catch(() => []),
    ]);

    [totalRanks, totalTraffic, totalAlerts, totalLeads, activeInstalls, leads, agencies] = await Promise.all([
      shopDb.rankHistory.count().catch(() => 0),
      shopDb.aiTrafficEvent.count().catch(() => 0),
      shopDb.hallucinationAlert.count().catch(() => 0),
      prisma.waitlistLead.count().catch(() => 0),
      shopDb.session.count({ where: { isOnline: false } }).catch(() => 0),
      prisma.waitlistLead.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      }).catch(() => []),
      prisma.agencyAccount.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      }).catch(() => []),
    ]);

    const since = new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
    [products, today, usage, jobs] = await Promise.all([
      shopDb.productGeoRecord.groupBy({ by: ["shop"], _max: { lastOptimizedAt: true } }),
      shopDb.apiUsage.groupBy({ by: ["shop"], where: { day: new Date().toISOString().slice(0, 10) },
        _sum: { calls: true } }),
      shopDb.apiUsage.groupBy({ by: ["shop"], where: { day: { gte: since } },
        _sum: { calls: true, costMicros: true, failures: true, unpriced: true } }),
      shopDb.productJob.groupBy({ by: ["shop", "state"], where: { state: { not: "done" } }, _count: true }),
    ]);
  } finally {
    if (prodUrl) await shopDb.$disconnect().catch(() => {});
  }

  const activeShopSet = new Set(activeSessions.map((s) => s.shop).filter((s) => !isTestShop(s)));
  const shops = allShops.filter((s) => activeShopSet.has(s.shop));

  const totalTextOps = shops.reduce((s, x) => s + x.optimizedCount, 0);
  const totalImages = shops.reduce((s, x) => s + x.imageGenCount, 0);
  const totalQueries = shops.reduce((s, x) => s + x.aiQueryCount, 0);
  const paidShops = shops.filter((s) => s.plan !== "FREE").length;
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
          background: "radial-gradient(circle at 20% 20%, rgba(99,102,241,0.22), transparent 40%), radial-gradient(circle at 80% 80%, rgba(16,185,129,0.16), transparent 40%), #070b14",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 24,
        }}
      >
        <div
          style={{
            width: "100%",
            maxWidth: 410,
            background: "rgba(15, 23, 42, 0.85)",
            border: "1px solid rgba(148, 163, 184, 0.18)",
            borderRadius: 20,
            padding: "34px 30px",
            boxShadow: "0 24px 60px rgba(0,0,0,0.55)",
            backdropFilter: "blur(12px)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 10 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 42,
                height: 42,
                borderRadius: 12,
                background: "linear-gradient(135deg, #6366f1 0%, #22d3ee 100%)",
                color: "#fff",
                fontSize: 20,
                boxShadow: "0 0 24px rgba(99,102,241,0.45)",
              }}
            >
              🛡
            </span>
            <div>
              <h2 style={{ margin: 0, fontSize: 19, color: "#f8fafc", letterSpacing: "-0.01em" }}>RankPulse Command</h2>
              <div style={{ fontSize: 12, color: "#94a3b8" }}>风控与 AI 用量实时数据大盘</div>
            </div>
          </div>
          <p style={{ color: "#94a3b8", fontSize: 13, lineHeight: 1.6, margin: "14px 0 20px" }}>
            请输入服务端配置的 <code style={{ background: "rgba(99,102,241,0.18)", padding: "2px 6px", borderRadius: 5, color: "#c7d2fe" }}>ADMIN_SECRET</code>（HttpOnly Cookie 鉴权，不经过 URL）。
          </p>
          {actionData?.message && (
            <div style={{ color: "#fca5a5", background: "rgba(239,68,68,0.14)", border: "1px solid rgba(239,68,68,0.35)", padding: "10px 12px", borderRadius: 10, fontSize: 12, marginBottom: 14 }}>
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
                padding: "12px 14px",
                borderRadius: 12,
                border: "1px solid rgba(148,163,184,0.25)",
                background: "rgba(2,6,23,0.7)",
                color: "#f8fafc",
                fontSize: 14,
                outline: "none",
              }}
            />
            <button
              type="submit"
              style={{
                padding: "12px 14px",
                borderRadius: 12,
                border: "none",
                background: "linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)",
                color: "#fff",
                fontWeight: 700,
                fontSize: 14,
                cursor: "pointer",
                boxShadow: "0 8px 24px rgba(99,102,241,0.35)",
              }}
            >
              进入指挥台 →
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
    background: "rgba(15, 23, 42, 0.78)",
    border: "1px solid rgba(148, 163, 184, 0.14)",
    borderRadius: 16,
    padding: "18px 20px",
    boxShadow: "0 8px 30px rgba(0,0,0,0.28)",
    backdropFilter: "blur(10px)",
  };
  const sectionTitleStyle: React.CSSProperties = {
    fontSize: 15,
    fontWeight: 700,
    color: "#f1f5f9",
    margin: 0,
    letterSpacing: "-0.01em",
  };
  const thStyle: React.CSSProperties = {
    padding: "11px 14px",
    fontSize: 11,
    fontWeight: 600,
    color: "#94a3b8",
    textTransform: "uppercase",
    letterSpacing: "0.04em",
    whiteSpace: "nowrap",
    borderBottom: "1px solid rgba(148, 163, 184, 0.14)",
    background: "rgba(2, 6, 23, 0.45)",
  };
  const tdStyle: React.CSSProperties = {
    padding: "12px 14px",
    fontSize: 13,
    color: "#e2e8f0",
    borderBottom: "1px solid rgba(148, 163, 184, 0.08)",
    verticalAlign: "middle",
  };
  const planBadge = (plan: string) => {
    const map: Record<string, { bg: string; color: string; border: string }> = {
      SCALE: { bg: "rgba(245,158,11,0.16)", color: "#fcd34d", border: "rgba(245,158,11,0.35)" },
      PRO: { bg: "rgba(139,92,246,0.18)", color: "#c4b5fd", border: "rgba(139,92,246,0.38)" },
      STARTER: { bg: "rgba(16,185,129,0.16)", color: "#6ee7b7", border: "rgba(16,185,129,0.35)" },
      FREE: { bg: "rgba(148,163,184,0.12)", color: "#cbd5e1", border: "rgba(148,163,184,0.22)" },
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
          border: `1px solid ${st.border}`,
          letterSpacing: "0.02em",
        }}
      >
        {plan}
      </span>
    );
  };
  const usageBar = (used: number, limit: number, gradient: string) => {
    const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    const danger = pct >= 90;
    return (
      <div style={{ minWidth: 100 }}>
        <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 5, ...numStyle }}>
          <span style={{ fontWeight: 700, color: danger ? "#fca5a5" : "#f8fafc" }}>{used}</span>
          <span style={{ color: "#64748b" }}>/ {limit}</span>
        </div>
        <div style={{ height: 6, background: "rgba(148,163,184,0.14)", borderRadius: 999, overflow: "hidden" }}>
          <div
            style={{
              width: `${pct}%`,
              height: "100%",
              background: danger ? "linear-gradient(90deg, #ef4444, #f97316)" : gradient,
              borderRadius: 999,
              boxShadow: danger ? "0 0 10px rgba(239,68,68,0.6)" : "none",
            }}
          />
        </div>
      </div>
    );
  };

  const rawPlanTotal =
    summary.planBreakdown.FREE + summary.planBreakdown.STARTER + summary.planBreakdown.PRO + summary.planBreakdown.SCALE;
  const totalPlanShops = Math.max(1, rawPlanTotal);
  const planSegments = [
    { key: "FREE", label: "Free", count: summary.planBreakdown.FREE, color: "#64748b" },
    { key: "STARTER", label: "Starter", count: summary.planBreakdown.STARTER, color: "#10b981" },
    { key: "PRO", label: "Pro", count: summary.planBreakdown.PRO, color: "#818cf8" },
    { key: "SCALE", label: "Scale", count: summary.planBreakdown.SCALE, color: "#f59e0b" },
  ];

  // 计算 SVG 环形图偏移
  const radius = 52;
  const circumference = 2 * Math.PI * radius;
  let cumulativePct = 0;
  const donutSlices = planSegments
    .filter((s) => s.count > 0)
    .map((s) => {
      const pct = s.count / totalPlanShops;
      const dash = pct * circumference;
      const offset = -cumulativePct * circumference;
      cumulativePct += pct;
      return { ...s, dash, offset };
    });

  const funnelMax = Math.max(1, funnel.visits, funnel.audits, funnel.manual, funnel.subscriptions);
  const funnelSteps = [
    { label: "打开首页", count: funnel.visits, prev: funnel.visits, gradient: "linear-gradient(90deg, #3b82f6, #22d3ee)" },
    { label: "完成商品诊断", count: funnel.audits, prev: funnel.visits, gradient: "linear-gradient(90deg, #6366f1, #3b82f6)" },
    { label: "手动优化", count: funnel.manual, prev: funnel.audits, gradient: "linear-gradient(90deg, #8b5cf6, #6366f1)" },
    { label: "有效非测试订阅", count: funnel.subscriptions, prev: funnel.manual, gradient: "linear-gradient(90deg, #10b981, #34d399)" },
  ];

  const orBal = summary.openrouterBalance;
  const orLow = orBal ? orBal.remainingUsd < 1 : false;

  return (
    <div
      style={{
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'PingFang SC', 'Microsoft YaHei', sans-serif",
        background:
          "radial-gradient(ellipse 80% 50% at 50% -15%, rgba(99,102,241,0.22), transparent 60%), radial-gradient(ellipse 50% 40% at 95% 20%, rgba(16,185,129,0.10), transparent 55%), #070b14",
        minHeight: "100vh",
        color: "#e2e8f0",
        paddingBottom: 56,
      }}
    >
      {/* 顶部发光导航栏 */}
      <header
        style={{
          background: "rgba(7, 11, 20, 0.78)",
          backdropFilter: "blur(14px)",
          borderBottom: "1px solid rgba(148, 163, 184, 0.12)",
          position: "sticky",
          top: 0,
          zIndex: 30,
        }}
      >
        <div
          style={{
            maxWidth: 1360,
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
                width: 36,
                height: 36,
                borderRadius: 10,
                background: "linear-gradient(135deg, #6366f1 0%, #22d3ee 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 17,
                boxShadow: "0 0 20px rgba(99,102,241,0.45)",
              }}
            >
              🛡
            </div>
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 16, fontWeight: 800, color: "#f8fafc", letterSpacing: "-0.02em" }}>
                  RankPulse Command Center
                </span>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                    fontSize: 10,
                    fontWeight: 700,
                    color: "#6ee7b7",
                    background: "rgba(16,185,129,0.14)",
                    border: "1px solid rgba(16,185,129,0.35)",
                    padding: "2px 8px",
                    borderRadius: 999,
                    letterSpacing: "0.06em",
                  }}
                >
                  <span style={{ width: 6, height: 6, borderRadius: 999, background: "#10b981", boxShadow: "0 0 8px #10b981" }} />
                  LIVE
                </span>
              </div>
              <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 1 }}>
                站长风控 · 获客漏斗 · AI 算力与成本监控大盘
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
                  padding: "6px 11px",
                  borderRadius: 9,
                  background: "rgba(148,163,184,0.08)",
                  border: "1px solid rgba(148,163,184,0.12)",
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
                fontWeight: 700,
                textDecoration: "none",
                padding: "6px 12px",
                borderRadius: 9,
                background: "linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)",
                boxShadow: "0 4px 14px rgba(99,102,241,0.35)",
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
                padding: "6px 12px",
                borderRadius: 9,
                border: "1px solid rgba(148,163,184,0.25)",
                background: "rgba(15,23,42,0.7)",
              }}
            >
              /agency ↗
            </a>
          </nav>
        </div>
      </header>

      <main
        style={{
          maxWidth: 1360,
          margin: "0 auto",
          padding: "24px 24px 0",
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
              background: actionData.ok === false ? "rgba(239,68,68,0.14)" : "rgba(16,185,129,0.14)",
              border: `1px solid ${actionData.ok === false ? "rgba(239,68,68,0.38)" : "rgba(16,185,129,0.38)"}`,
              color: actionData.ok === false ? "#fca5a5" : "#6ee7b7",
              fontSize: 13,
              fontWeight: 600,
            }}
          >
            {actionData.ok === false ? "⚠ " : "✓ "}
            {actionData.message}
          </div>
        )}

        {/* 模型余额与算力状态栏（顶部霓虹色条） */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
            gap: 14,
          }}
        >
          <div style={{ ...cardStyle, padding: "16px 18px", borderTop: "3px solid #f59e0b" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 500 }}>近 30 天已计价成本估算</span>
              <span style={{ fontSize: 10, padding: "2px 7px", borderRadius: 999, background: "rgba(245,158,11,0.15)", color: "#fcd34d", fontWeight: 700 }}>USD</span>
            </div>
            <div style={{ fontSize: 28, fontWeight: 800, color: "#fef3c7", marginTop: 8, letterSpacing: "-0.02em", ...numStyle }}>
              ${summary.totalCost.toFixed(4)}
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6, ...numStyle }}>
              未计价请求 <strong style={{ color: "#fcd34d" }}>{summary.unpriced}</strong> 次 · 日上限 {summary.dailyCap}
            </div>
          </div>

          <div
            style={{
              ...cardStyle,
              padding: "16px 18px",
              borderTop: `3px solid ${orBal ? (orLow ? "#ef4444" : "#10b981") : "#475569"}`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 500 }}>OpenRouter 余额</span>
              <span
                style={{
                  fontSize: 10,
                  padding: "2px 7px",
                  borderRadius: 999,
                  background: orBal ? (orLow ? "rgba(239,68,68,0.18)" : "rgba(16,185,129,0.16)") : "rgba(148,163,184,0.14)",
                  color: orBal ? (orLow ? "#fca5a5" : "#6ee7b7") : "#94a3b8",
                  fontWeight: 700,
                }}
              >
                {orBal ? (orLow ? "LOW" : "OK") : "OFF"}
              </span>
            </div>
            <div
              style={{
                fontSize: 28,
                fontWeight: 800,
                color: orBal ? (orLow ? "#fca5a5" : "#6ee7b7") : "#64748b",
                marginTop: 8,
                letterSpacing: "-0.02em",
                ...numStyle,
              }}
            >
              {orBal ? `$${orBal.remainingUsd.toFixed(4)}` : "未配置"}
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6, ...numStyle }}>
              {orBal
                ? `已用 $${orBal.totalUsageUsd.toFixed(2)} / 总额 $${orBal.totalCreditsUsd.toFixed(2)}`
                : "暂不可查询或未设置 KEY"}
            </div>
          </div>

          <div
            style={{
              ...cardStyle,
              padding: "16px 18px",
              borderTop: `3px solid ${summary.deepseekBalance ? "#22d3ee" : "#475569"}`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 500 }}>DeepSeek 余额</span>
              <span
                style={{
                  fontSize: 10,
                  padding: "2px 7px",
                  borderRadius: 999,
                  background: summary.deepseekBalance ? "rgba(34,211,238,0.15)" : "rgba(148,163,184,0.14)",
                  color: summary.deepseekBalance ? "#67e8f9" : "#94a3b8",
                  fontWeight: 700,
                }}
              >
                {summary.deepseekBalance ? "LIVE" : "OFF"}
              </span>
            </div>
            <div
              style={{
                fontSize: 28,
                fontWeight: 800,
                color: summary.deepseekBalance ? "#67e8f9" : "#64748b",
                marginTop: 8,
                letterSpacing: "-0.02em",
                ...numStyle,
              }}
            >
              {summary.deepseekBalance
                ? `${summary.deepseekBalance.balance} ${summary.deepseekBalance.currency}`
                : "未配置"}
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6 }}>
              {summary.deepseekBalance ? "API 实时返回" : "暂不可查询或未设置 KEY"}
            </div>
          </div>

          <div
            style={{
              ...cardStyle,
              padding: "16px 18px",
              borderTop: `3px solid ${summary.seedreamConfigured ? "#818cf8" : "#475569"}`,
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 500 }}>Seedream 生图通道</span>
              <span
                style={{
                  fontSize: 10,
                  padding: "2px 7px",
                  borderRadius: 999,
                  background: summary.seedreamConfigured ? "rgba(129,140,248,0.16)" : "rgba(148,163,184,0.14)",
                  color: summary.seedreamConfigured ? "#c7d2fe" : "#94a3b8",
                  fontWeight: 700,
                }}
              >
                {summary.seedreamConfigured ? "READY" : "OFF"}
              </span>
            </div>
            <div
              style={{
                fontSize: 28,
                fontWeight: 800,
                color: summary.seedreamConfigured ? "#c7d2fe" : "#64748b",
                marginTop: 8,
                letterSpacing: "-0.02em",
              }}
            >
              {summary.seedreamConfigured ? "已配置" : "未配置"}
            </div>
            <div style={{ fontSize: 11, color: "#94a3b8", marginTop: 6 }}>
              {summary.seedreamConfigured ? "无公开余额接口，请查方舟控制台" : "未检测到 API Key"}
            </div>
          </div>
        </section>

        {/* 核心 KPI 卡片行 */}
        <section
          id="overview"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(185px, 1fr))",
            gap: 12,
          }}
        >
          {[
            { icon: "🏪", label: "累计店铺 / 付费订阅", value: `${summary.totalShops} / ${summary.paidShops}`, sub: `有效授权 ${summary.activeInstalls} 家`, accent: "#818cf8" },
            { icon: "👥", label: "/check 独立访客", value: summary.uniqueCheckStats ? summary.uniqueCheckStats.totalUniqueIps : "—", sub: summary.uniqueCheckStats ? `今日 +${summary.uniqueCheckStats.todayUniqueIps} (${summary.uniqueCheckStats.date})` : "1 IP = 1 人去重", accent: "#22d3ee" },
            { icon: "✨", label: "本期文字优化", value: summary.totalTextOps, sub: `有优化记录 ${summary.optimized} 家`, accent: "#3b82f6" },
            { icon: "🎨", label: "本期生图积分", value: summary.totalImages, sub: `有商品记录 ${summary.checked} 家`, accent: "#a78bfa" },
            { icon: "🌐", label: "本期 AI 联网查询", value: summary.totalQueries, sub: `AI 流量事件 ${summary.totalTraffic}`, accent: "#34d399" },
            { icon: "🚨", label: "历史排名 / 幻觉告警", value: `${summary.totalRanks} / ${summary.totalAlerts}`, sub: `Waitlist 线索 ${summary.totalLeads} 条`, accent: "#fbbf24" },
          ].map((k) => (
            <div key={k.label} style={{ ...cardStyle, padding: "15px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 8,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "rgba(148,163,184,0.1)",
                    fontSize: 13,
                  }}
                >
                  {k.icon}
                </span>
                <span style={{ fontSize: 12, color: "#94a3b8", fontWeight: 500 }}>{k.label}</span>
              </div>
              <div style={{ fontSize: 25, fontWeight: 800, color: "#f8fafc", marginTop: 10, letterSpacing: "-0.02em", ...numStyle }}>
                {k.value}
              </div>
              <div style={{ fontSize: 11, color: k.accent, marginTop: 5, fontWeight: 500, ...numStyle }}>{k.sub}</div>
            </div>
          ))}
        </section>

        {/* 双栏核心可视化：SVG 环形套餐分布 + 阶梯漏斗与回访 */}
        <section
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(430px, 1fr))",
            gap: 16,
          }}
        >
          {/* 左侧：安装与套餐分布 */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
              <h2 style={sectionTitleStyle}>安装与套餐分布</h2>
              <span style={{ fontSize: 12, color: "#94a3b8", ...numStyle }}>
                优化店付费占比{" "}
                <strong style={{ color: "#6ee7b7" }}>
                  {summary.optimized ? ((100 * summary.optimizedPaid) / summary.optimized).toFixed(1) + "%" : "暂无"}
                </strong>
              </span>
            </div>

            {summary.prodStats && (
              <div
                style={{
                  background: "rgba(99,102,241,0.12)",
                  border: "1px solid rgba(99,102,241,0.3)",
                  borderRadius: 12,
                  padding: "10px 12px",
                  fontSize: 12,
                  color: "#c7d2fe",
                  marginBottom: 16,
                  ...numStyle,
                }}
              >
                <strong style={{ color: "#fff" }}>生产库（main）</strong>：累计 {summary.prodStats.totalShops} 家 · 有效授权{" "}
                {summary.prodStats.activeInstalls} 家 · 付费 {summary.prodStats.paidShops} 家（Starter{" "}
                {summary.prodStats.planBreakdown.STARTER} · Pro {summary.prodStats.planBreakdown.PRO} · Scale{" "}
                {summary.prodStats.planBreakdown.SCALE} · Free {summary.prodStats.planBreakdown.FREE}）
              </div>
            )}

            <div style={{ display: "flex", alignItems: "center", gap: 24, flexWrap: "wrap", marginBottom: 14 }}>
              {/* SVG 环形图 */}
              <div style={{ position: "relative", width: 136, height: 136, flexShrink: 0 }}>
                <svg width="136" height="136" viewBox="0 0 136 136">
                  <circle
                    cx="68"
                    cy="68"
                    r={radius}
                    fill="none"
                    stroke="rgba(148,163,184,0.12)"
                    strokeWidth="16"
                  />
                  {donutSlices.map((s) => (
                    <circle
                      key={s.key}
                      cx="68"
                      cy="68"
                      r={radius}
                      fill="none"
                      stroke={s.color}
                      strokeWidth="16"
                      strokeDasharray={`${s.dash} ${circumference}`}
                      strokeDashoffset={s.offset}
                      transform="rotate(-90 68 68)"
                    />
                  ))}
                </svg>
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <span style={{ fontSize: 24, fontWeight: 800, color: "#f8fafc", ...numStyle }}>{rawPlanTotal}</span>
                  <span style={{ fontSize: 10, color: "#94a3b8", textTransform: "uppercase", letterSpacing: "0.05em" }}>Shops</span>
                </div>
              </div>

              {/* 右侧图例与占比 */}
              <div style={{ flex: 1, minWidth: 200, display: "flex", flexDirection: "column", gap: 10 }}>
                {planSegments.map((seg) => {
                  const pct = rawPlanTotal > 0 ? Math.round((seg.count / rawPlanTotal) * 100) : 0;
                  return (
                    <div key={seg.key}>
                      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 4 }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 7, color: "#e2e8f0", fontWeight: 500 }}>
                          <span style={{ width: 9, height: 9, borderRadius: 999, background: seg.color }} />
                          {seg.label}
                        </span>
                        <span style={{ ...numStyle, color: "#f8fafc", fontWeight: 700 }}>
                          {seg.count} <span style={{ color: "#64748b", fontWeight: 400 }}>({pct}%)</span>
                        </span>
                      </div>
                      <div style={{ height: 5, background: "rgba(148,163,184,0.12)", borderRadius: 999, overflow: "hidden" }}>
                        <div style={{ width: `${pct}%`, height: "100%", background: seg.color, borderRadius: 999 }} />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ display: "flex", gap: 16, fontSize: 12, color: "#94a3b8", flexWrap: "wrap", ...numStyle }}>
              <span>有商品记录：<strong style={{ color: "#f8fafc" }}>{summary.checked}</strong> 家</span>
              <span>有优化记录：<strong style={{ color: "#f8fafc" }}>{summary.optimized}</strong> 家</span>
              <span>其中当前付费：<strong style={{ color: "#6ee7b7" }}>{summary.optimizedPaid}</strong> 家</span>
            </div>
          </div>

          {/* 右侧：首次观测漏斗与回访 */}
          <div style={cardStyle}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <h2 style={sectionTitleStyle}>首次观测漏斗与回访</h2>
              <span
                style={{
                  fontSize: 11,
                  padding: "3px 9px",
                  borderRadius: 999,
                  background: "rgba(16,185,129,0.14)",
                  border: "1px solid rgba(16,185,129,0.3)",
                  color: "#6ee7b7",
                  fontWeight: 700,
                  ...numStyle,
                }}
              >
                首页→订阅 {percent(funnel.subscriptions, funnel.visits)}
              </span>
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 13, marginBottom: 16 }}>
              {funnelSteps.map((step, idx) => {
                const widthPct = step.count > 0 ? Math.max(4, Math.round((step.count / funnelMax) * 100)) : 0;
                const conv = idx === 0 ? "100%" : step.prev > 0 ? ((100 * step.count) / step.prev).toFixed(1) + "%" : "—";
                return (
                  <div key={step.label}>
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, marginBottom: 5 }}>
                      <span style={{ color: "#e2e8f0", fontWeight: 500 }}>
                        <span style={{ color: "#64748b", marginRight: 6 }}>0{idx + 1}</span>
                        {step.label}
                      </span>
                      <span style={{ ...numStyle }}>
                        <strong style={{ color: "#f8fafc", marginRight: 8 }}>{step.count}</strong>
                        <span style={{ fontSize: 11, color: "#94a3b8" }}>较上步 {conv}</span>
                      </span>
                    </div>
                    <div style={{ height: 12, background: "rgba(148,163,184,0.12)", borderRadius: 999, overflow: "hidden" }}>
                      <div
                        style={{
                          width: `${widthPct}%`,
                          height: "100%",
                          background: step.gradient,
                          borderRadius: 999,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 10 }}>
              <div
                style={{
                  fontSize: 12,
                  background: "rgba(16,185,129,0.12)",
                  border: "1px solid rgba(16,185,129,0.3)",
                  color: "#6ee7b7",
                  padding: "5px 10px",
                  borderRadius: 9,
                  ...numStyle,
                }}
              >
                手动优化→订阅：<strong>{percent(funnel.subscriptions, funnel.manual)}</strong>
              </div>
              {funnel.retention.map((r) => (
                <div
                  key={r.day}
                  style={{
                    fontSize: 12,
                    background: "rgba(148,163,184,0.08)",
                    border: "1px solid rgba(148,163,184,0.16)",
                    color: "#cbd5e1",
                    padding: "5px 10px",
                    borderRadius: 9,
                    ...numStyle,
                  }}
                >
                  D{r.day} 回访：<strong style={{ color: "#f8fafc" }}>{r.returned}/{r.eligible}</strong>（{percent(r.returned, r.eligible)}）
                </div>
              ))}
            </div>
            <div style={{ fontSize: 11, color: "#64748b", lineHeight: 1.5 }}>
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
            <div style={{ padding: "15px 20px", borderBottom: "1px solid rgba(148,163,184,0.12)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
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
                        <td style={{ ...tdStyle, fontWeight: 600, color: "#f8fafc" }}>{row.source}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.landing}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.checker}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.completed}</td>
                        <td style={{ ...tdStyle, fontWeight: 700, color: row.leads > 0 ? "#6ee7b7" : "#94a3b8", ...numStyle }}>{row.leads}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.report}</td>
                        <td style={{ ...tdStyle, ...numStyle }}>{row.storeClicks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div style={{ padding: 20, fontSize: 13, color: "#64748b" }}>统计暂不可用</div>
            )}
          </div>

          <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
            <div style={{ padding: "15px 20px", borderBottom: "1px solid rgba(148,163,184,0.12)", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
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
                      <td style={{ ...tdStyle, fontWeight: 700, color: row.unpriced ? "#fcd34d" : "#6ee7b7", ...numStyle }}>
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
          <div style={{ padding: "15px 20px", borderBottom: "1px solid rgba(148,163,184,0.12)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <div>
              <h2 style={sectionTitleStyle}>商家监控与风控</h2>
              <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>共 {shops.length} 家有效活跃商家（已过滤测试店）</div>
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
                  <th style={thStyle}>加购</th>
                  <th style={thStyle}>30 天请求 / 失败</th>
                  <th style={thStyle}>估算成本 / 未计价</th>
                  <th style={thStyle}>队列 / 失败</th>
                  <th style={thStyle}>操作</th>
                </tr>
              </thead>
              <tbody>
                {shops.length === 0 ? (
                  <tr>
                    <td colSpan={10} style={{ ...tdStyle, textAlign: "center", color: "#64748b", padding: 30 }}>
                      暂无活跃商家记录
                    </td>
                  </tr>
                ) : (
                  shops.map((s) => (
                    <tr key={s.shop}>
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#f8fafc", whiteSpace: "nowrap" }}>{s.shop}</td>
                      <td style={tdStyle}>{planBadge(s.plan)}</td>
                      <td style={tdStyle}>{usageBar(s.optimizedCount, s.optimizedLimit, "linear-gradient(90deg, #3b82f6, #22d3ee)")}</td>
                      <td style={tdStyle}>{usageBar(s.imageGenCount, s.imageGenLimit, "linear-gradient(90deg, #8b5cf6, #c084fc)")}</td>
                      <td style={tdStyle}>{usageBar(s.aiQueryCount, s.aiQueryLimit, "linear-gradient(90deg, #10b981, #34d399)")}</td>
                      <td style={{ ...tdStyle, ...numStyle }}>{s.extraImageCredits}</td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", ...numStyle }}>
                        {s.apiCalls} <span style={{ color: "#64748b", fontSize: 11 }}>(今 {s.todayCalls})</span> /{" "}
                        <span style={{ color: s.apiFailures > 0 ? "#fca5a5" : "#64748b", fontWeight: s.apiFailures > 0 ? 700 : 400 }}>
                          {s.apiFailures}
                        </span>
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", ...numStyle }}>
                        ${s.apiCost.toFixed(4)} / {s.apiUnpriced}
                      </td>
                      <td style={{ ...tdStyle, whiteSpace: "nowrap", ...numStyle }}>
                        {s.backlog} /{" "}
                        <span style={{ color: s.failedJobs > 0 ? "#fca5a5" : "#64748b", fontWeight: s.failedJobs > 0 ? 700 : 400 }}>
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
                                padding: "5px 10px",
                                fontSize: 11,
                                fontWeight: 600,
                                borderRadius: 7,
                                border: "1px solid rgba(148,163,184,0.28)",
                                background: "rgba(30,41,59,0.8)",
                                color: "#e2e8f0",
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
                                padding: "5px 10px",
                                fontSize: 11,
                                fontWeight: 600,
                                borderRadius: 7,
                                border: "1px solid rgba(239,68,68,0.4)",
                                background: "rgba(239,68,68,0.14)",
                                color: "#fca5a5",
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
          <div style={{ padding: "15px 20px", borderBottom: "1px solid rgba(148,163,184,0.12)", display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
            <h2 style={sectionTitleStyle}>📬 线索邮箱（/check 体检 &amp; /build 建站咨询 · 最新 50 条）</h2>
            <div style={{ display: "flex", gap: 14 }}>
              <a href="/build" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#34d399", fontWeight: 600, textDecoration: "none" }}>
                打开建站落地页 ↗
              </a>
              <a href="/check" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#818cf8", fontWeight: 600, textDecoration: "none" }}>
                打开体检落地页 ↗
              </a>
            </div>
          </div>
          {leads.length === 0 ? (
            <div style={{ padding: "24px 20px", fontSize: 13, color: "#94a3b8" }}>
              暂无邮箱线索。把 <code style={{ color: "#c7d2fe" }}>/build</code> 或 <code style={{ color: "#c7d2fe" }}>/check</code> 链接分享出去后，留资商家会实时出现在这里。
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
                <thead>
                  <tr>
                    <th style={thStyle}>来源</th>
                    <th style={thStyle}>邮箱</th>
                    <th style={thStyle}>店铺域名</th>
                    <th style={thStyle}>需求 / 检测关键词</th>
                    <th style={thStyle}>状态 / AI 排名</th>
                    <th style={thStyle}>提交时间</th>
                  </tr>
                </thead>
                <tbody>
                  {leads.map((l) => {
                    const isBuild = l.keyword.startsWith("[BUILD:");
                    return (
                      <tr key={l.id}>
                        <td style={tdStyle}>
                          {isBuild ? (
                            <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "rgba(16,185,129,0.18)", border: "1px solid rgba(16,185,129,0.4)", color: "#6ee7b7", whiteSpace: "nowrap" }}>
                              建站咨询
                            </span>
                          ) : (
                            <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "rgba(99,102,241,0.16)", border: "1px solid rgba(99,102,241,0.35)", color: "#c7d2fe", whiteSpace: "nowrap" }}>
                              GEO 体检
                            </span>
                          )}
                        </td>
                        <td style={{ ...tdStyle, fontWeight: 600, color: "#f8fafc" }}>{l.email}</td>
                        <td style={tdStyle}>{l.storeDomain}</td>
                        <td style={{ ...tdStyle, color: isBuild ? "#e2e8f0" : "#94a3b8" }}>{l.keyword}</td>
                        <td style={tdStyle}>
                          {isBuild ? (
                            <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "rgba(251,191,36,0.15)", border: "1px solid rgba(251,191,36,0.35)", color: "#fde68a" }}>
                              待跟进
                            </span>
                          ) : l.lastRank ? (
                            <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "rgba(16,185,129,0.16)", border: "1px solid rgba(16,185,129,0.35)", color: "#6ee7b7", ...numStyle }}>
                              #{l.lastRank}
                            </span>
                          ) : (
                            <span style={{ padding: "2px 9px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "rgba(239,68,68,0.14)", border: "1px solid rgba(239,68,68,0.35)", color: "#fca5a5" }}>
                              未上榜
                            </span>
                          )}
                        </td>
                        <td style={{ ...tdStyle, color: "#64748b", fontSize: 12, whiteSpace: "nowrap", ...numStyle }}>
                          {l.createdAt.slice(0, 16).replace("T", " ")}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Agency 代理商账号管理 */}
        <section id="agencies" style={cardStyle}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
            <h2 style={sectionTitleStyle}>🏢 Agency 代理商账号开通与分配</h2>
            <a href="/agency" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#818cf8", fontWeight: 600, textDecoration: "none" }}>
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
              background: "rgba(2, 6, 23, 0.45)",
              border: "1px solid rgba(148,163,184,0.14)",
              borderRadius: 12,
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
              style={{ flex: "1 1 200px", padding: "9px 12px", borderRadius: 9, border: "1px solid rgba(148,163,184,0.22)", fontSize: 13, background: "rgba(15,23,42,0.85)", color: "#f8fafc", outline: "none" }}
            />
            <input
              type="text"
              name="agencyShops"
              placeholder="绑定店铺域名（逗号分隔，如 store1.myshopify.com）"
              required
              style={{ flex: "2 1 300px", padding: "9px 12px", borderRadius: 9, border: "1px solid rgba(148,163,184,0.22)", fontSize: 13, background: "rgba(15,23,42,0.85)", color: "#f8fafc", outline: "none" }}
            />
            <select
              name="agencyTier"
              defaultValue="STARTER"
              style={{ padding: "9px 12px", borderRadius: 9, border: "1px solid rgba(148,163,184,0.22)", fontSize: 13, background: "rgba(15,23,42,0.85)", color: "#f8fafc" }}
            >
              <option value="STARTER">Starter ($99/mo · 5 店)</option>
              <option value="GROWTH">Growth ($199/mo · 15 店)</option>
              <option value="UNLIMITED">Unlimited ($299/mo · 不限)</option>
            </select>
            <button
              type="submit"
              style={{
                padding: "9px 16px",
                borderRadius: 9,
                border: "none",
                background: "linear-gradient(135deg, #6366f1 0%, #3b82f6 100%)",
                color: "#fff",
                fontWeight: 700,
                fontSize: 13,
                cursor: "pointer",
                boxShadow: "0 4px 14px rgba(99,102,241,0.35)",
              }}
            >
              + 生成 Agency Key
            </button>
          </Form>

          {agencies.length > 0 && (
            <div style={{ overflowX: "auto", border: "1px solid rgba(148,163,184,0.14)", borderRadius: 12 }}>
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
                      <td style={{ ...tdStyle, fontWeight: 600, color: "#f8fafc" }}>{a.name}</td>
                      <td style={{ ...tdStyle, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 12, color: "#c7d2fe" }}>{a.apiKeyMasked}</td>
                      <td style={{ ...tdStyle, color: "#94a3b8", fontSize: 12 }}>{a.shopsJson}</td>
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
                              padding: "5px 10px",
                              fontSize: 11,
                              fontWeight: 600,
                              borderRadius: 7,
                              border: "1px solid rgba(239,68,68,0.4)",
                              background: "rgba(239,68,68,0.14)",
                              color: "#fca5a5",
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
