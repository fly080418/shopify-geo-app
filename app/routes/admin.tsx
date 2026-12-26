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
      <div style={{ fontFamily: "system-ui, sans-serif", padding: 48, maxWidth: 380, margin: "60px auto" }}>
        <h2 style={{ marginBottom: 8 }}>🛡 RankPulse 站长后台登录</h2>
        <p style={{ color: "#64748b", fontSize: 13, marginBottom: 16 }}>
          请输入 Cloud Run 中配置的 <code>ADMIN_SECRET</code>（通过 HttpOnly Cookie 鉴权，不经过 URL）：
        </p>
        {actionData?.message && (
          <div style={{ color: "#991b1b", background: "#fef2f2", padding: "8px 10px", borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
            {actionData.message}
          </div>
        )}
        <Form method="post" action="/admin" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input type="hidden" name="intent" value="login" />
          <input
            type="password"
            name="secret"
            placeholder="输入 ADMIN_SECRET"
            required
            style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 }}
          />
          <button
            type="submit"
            style={{ padding: "10px 14px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            登录后台
          </button>
        </Form>
      </div>
    );
  }

  const { summary, shops, leads, agencies } = data;
  const { funnel } = summary;
  const percent = (n: number, base: number) => base ? (100 * n / base).toFixed(1) + "%" : "样本不足";

  return (
    <div
      style={{
        fontFamily: "system-ui, -apple-system, sans-serif",
        background: "#f8fafc",
        minHeight: "100vh",
        padding: "28px 32px",
        color: "#0f172a",
      }}
    >
      <div style={{ maxWidth: 1180, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22 }}>🛡 RankPulse 站长风控与 AI 用量监控后台</h1>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>
              实时监控全平台商家 API 消耗、预估成本与限流状态
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div style={{ fontSize: 12, background: "#fef3c7", color: "#92400e", padding: "6px 12px", borderRadius: 999, fontWeight: 700 }}>
              近 30 天已计价请求估算 ${summary.totalCost.toFixed(4)} · 未计价 {summary.unpriced} 次
            </div>
            <div
              style={{
                fontSize: 12,
                background: summary.openrouterBalance
                  ? summary.openrouterBalance.remainingUsd < 1
                    ? "#fee2e2"
                    : "#dcfce7"
                  : "#f1f5f9",
                color: summary.openrouterBalance
                  ? summary.openrouterBalance.remainingUsd < 1
                    ? "#991b1b"
                    : "#166534"
                  : "#475569",
                padding: "6px 12px",
                borderRadius: 999,
                fontWeight: 700,
              }}
            >
              {summary.openrouterBalance
                ? `OpenRouter 余额 $${summary.openrouterBalance.remainingUsd.toFixed(4)}（已用 $${summary.openrouterBalance.totalUsageUsd.toFixed(2)} / 总 $${summary.openrouterBalance.totalCreditsUsd.toFixed(2)}）`
                : "OpenRouter 余额：未配置或暂不可查询"}
            </div>
            <div
              style={{
                fontSize: 12,
                background: summary.deepseekBalance ? "#dcfce7" : "#f1f5f9",
                color: summary.deepseekBalance ? "#166534" : "#475569",
                padding: "6px 12px",
                borderRadius: 999,
                fontWeight: 700,
              }}
            >
              {summary.deepseekBalance
                ? `DeepSeek 余额 ${summary.deepseekBalance.balance} ${summary.deepseekBalance.currency}`
                : "DeepSeek 余额：未配置或暂不可查询"}
            </div>
            <div
              style={{
                fontSize: 12,
                background: summary.seedreamConfigured ? "#e0e7ff" : "#f1f5f9",
                color: summary.seedreamConfigured ? "#3730a3" : "#475569",
                padding: "6px 12px",
                borderRadius: 999,
                fontWeight: 700,
              }}
            >
              {summary.seedreamConfigured ? "Seedream：已配置 Key（无公开余额接口，请至方舟控制台查看）" : "Seedream：未配置"}
            </div>
          </div>
        </div>

        <section style={{ background: "white", borderRadius: 12, padding: 16 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>安装与订阅概览</h2>
          {summary.prodStats && (
            <p style={{ fontWeight: 700, color: "#4338ca", background: "#eef2ff", padding: "8px 12px", borderRadius: 8 }}>
              生产库（main）：累计安装 {summary.prodStats.totalShops} 家 · 有效授权 {summary.prodStats.activeInstalls} 家 · 付费订阅 {summary.prodStats.paidShops} 家（Starter {summary.prodStats.planBreakdown.STARTER} · Pro {summary.prodStats.planBreakdown.PRO} · Scale {summary.prodStats.planBreakdown.SCALE} · Free {summary.prodStats.planBreakdown.FREE}）
            </p>
          )}
          <p style={{ fontWeight: 600 }}>
            累计安装 {summary.totalShops} 家 · 当前有效授权 {summary.activeInstalls} 家 · 付费订阅 {summary.paidShops} 家（Starter {summary.planBreakdown.STARTER} · Pro {summary.planBreakdown.PRO} · Scale {summary.planBreakdown.SCALE} · Free {summary.planBreakdown.FREE}）
          </p>
          <p>有商品记录 {summary.checked} 家 · 有优化记录 {summary.optimized} 家 · 其中当前付费 {summary.optimizedPaid} 家</p>
          <p>优化店铺当前付费占比 {summary.optimized ? (100 * summary.optimizedPaid / summary.optimized).toFixed(1) + "%" : "暂无数据"}</p>
          <small>按保留的商品记录和当前套餐统计，含自动优化及测试店。无法据此判断付费先后顺序。单店每日 AI 请求上限（UTC）{summary.dailyCap}</small>
        </section>

        <section style={{ background: "white", borderRadius: 12, padding: 16 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>公开页获客 · 最近 30 个 UTC 自然日</h2>
          {summary.uniqueCheckStats && (
            <p style={{ fontWeight: 700, color: "#0f766e", background: "#f0fdfa", border: "1px solid #99f6e4", padding: "8px 12px", borderRadius: 8, marginTop: 0 }}>
              /check 独立访客（1 IP = 1 人，去重）：累计 {summary.uniqueCheckStats.totalUniqueIps} 人 · 今日（{summary.uniqueCheckStats.date} UTC）{summary.uniqueCheckStats.todayUniqueIps} 人
            </p>
          )}
          {summary.acquisition ? <div style={{ overflowX: "auto" }}><table style={{ width: "100%", minWidth: 700, textAlign: "left" }}>
            <thead><tr>{["来源", "首页打开", "检测页打开", "完成检测", "新线索", "报告打开", "商店跳转"].map(label => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{summary.acquisition.map(row => <tr key={row.source}>
              <td>{row.source}</td><td>{row.landing}</td><td>{row.checker}</td><td>{row.completed}</td>
              <td>{row.leads}</td><td>{row.report}</td><td>{row.storeClicks}</td>
            </tr>)}</tbody>
          </table></div> : <p>统计暂不可用</p>}
          <small>按当前链接的 utm_source 分组。页面及跳转按次数统计，检测含缓存，新线索按邮箱和店铺去重。跳转不代表安装，实际店铺行为见下方漏斗。</small>
        </section>
        <section style={{ background: "white", borderRadius: 12, padding: 16 }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>首次观测漏斗与回访</h2>
          <p>打开首页 {funnel.visits} → 完成商品诊断 {funnel.audits} → 手动优化 {funnel.manual} → 有效非测试订阅 {funnel.subscriptions}</p>
          <p>首页到订阅 {percent(funnel.subscriptions, funnel.visits)} · 手动优化到订阅 {percent(funnel.subscriptions, funnel.manual)}</p>
          {funnel.retention.map(r => <p key={r.day}>第 {r.day} 天回访 {r.returned} / {r.eligible}（{percent(r.returned, r.eligible)}）</p>)}
          <small>仅按上线后首次观测时间顺序统计，含已有店铺。订阅以 Shopify 返回的有效状态为准，不代表到账。回访按 UTC 自然日统计，仅纳入观察期已结束的店铺。删除店铺数据后不再计入。</small>
        </section>

        <section style={{ background: "white", borderRadius: 12, padding: 16, overflowX: "auto" }}>
          <h2 style={{ fontSize: 16, marginTop: 0 }}>按当前套餐估算 AI 成本（美元）</h2>
          <table style={{ width: "100%", textAlign: "left", minWidth: 580 }}>
            <thead><tr><th>套餐</th><th>店铺数</th><th>月标价合计</th><th>近 30 天已计价成本</th><th>未计价请求</th><th>标价减 AI 成本</th></tr></thead>
            <tbody>{summary.costs.map(row => <tr key={row.plan}>
              <td>{row.plan}</td><td>{row.count}</td><td>{row.list}</td><td>{row.cost.toFixed(4)}</td>
              <td>{row.unpriced}</td><td>{row.unpriced ? "成本不完整" : (row.list - row.cost).toFixed(4)}</td>
            </tr>)}</tbody>
          </table>
          <small>两组分析排除已识别的白名单测试店。按当前套餐归集历史请求，可能含试用或测试订阅。未扣除平台费用、退款、税款和基础设施开销，不能视为实际利润。</small>
        </section>

        {actionData?.message && (
          <div style={{ padding: "10px 14px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#065f46", fontSize: 13, fontWeight: 600 }}>
            ✓ {actionData.message}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          {[
            { label: "店铺记录 / 非免费套餐", value: `${summary.totalShops} / ${summary.paidShops}` },
            { label: "本期商品优化用量", value: summary.totalTextOps },
            { label: "本期图片额度用量", value: summary.totalImages },
            { label: "本期 AI 查询用量", value: summary.totalQueries },
            { label: "历史排名 / 幻觉告警", value: `${summary.totalRanks} / ${summary.totalAlerts}` },
            { label: "记录的 AI 流量事件", value: summary.totalTraffic },
            { label: "Waitlist 线索邮箱", value: summary.totalLeads },
          ].map((k) => (
            <div
              key={k.label}
              style={{
                background: "#fff",
                border: "1px solid #e2e8f0",
                borderRadius: 12,
                padding: "14px 16px",
              }}
            >
              <div style={{ fontSize: 12, color: "#64748b" }}>{k.label}</div>
              <div style={{ fontSize: 22, fontWeight: 800, marginTop: 6 }}>{k.value}</div>
            </div>
          ))}
        </div>

        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#475569" }}>
                <th style={{ padding: "12px 14px" }}>商家店铺</th>
                <th style={{ padding: "12px 14px" }}>套餐</th>
                <th style={{ padding: "12px 14px" }}>文字优化</th>
                <th style={{ padding: "12px 14px" }}>月度生图积分</th>
                <th style={{ padding: "12px 14px" }}>联网查询</th>
                <th style={{ padding: "12px 14px" }}>加购余额</th>
                <th style={{ padding: "12px 14px" }}>30 天请求 / 失败</th>
                <th style={{ padding: "12px 14px" }}>估算 USD / 未计价</th>
                <th style={{ padding: "12px 14px" }}>队列中 / 失败</th>
                <th style={{ padding: "12px 14px" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((s) => (
                <tr key={s.shop} style={{ borderTop: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "12px 14px", fontWeight: 600 }}>{s.shop}</td>
                  <td style={{ padding: "12px 14px" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: s.plan === "SCALE" ? "#fef3c7" : s.plan === "PRO" ? "#ede9fe" : s.plan === "STARTER" ? "#d1fae5" : "#f1f5f9", color: s.plan === "SCALE" ? "#92400e" : s.plan === "PRO" ? "#5b21b6" : s.plan === "STARTER" ? "#065f46" : "#475569" }}>
                      {s.plan}
                    </span>
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    {s.optimizedCount} / {s.optimizedLimit}
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    {s.imageGenCount} / {s.imageGenLimit}
                  </td>
                  <td style={{ padding: "12px 14px" }}>
                    {s.aiQueryCount} / {s.aiQueryLimit}
                  </td>
                  <td style={{ padding: "12px 14px" }}>{s.extraImageCredits}</td>
                  <td style={{ padding: "12px 14px" }}>{s.apiCalls}（今日 {s.todayCalls}） / {s.apiFailures}</td>
                  <td style={{ padding: "12px 14px" }}>${s.apiCost.toFixed(4)} / {s.apiUnpriced}</td>
                  <td style={{ padding: "12px 14px" }}>{s.backlog} / {s.failedJobs}</td>
                  <td style={{ padding: "12px 14px", display: "flex", gap: 6 }}>
                    <Form method="post">
                      <input type="hidden" name="shop" value={s.shop} />
                      <input type="hidden" name="intent" value="reset_usage" />
                      <button type="submit" style={{ padding: "4px 8px", fontSize: 11, borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", cursor: "pointer" }}>
                        重置用量
                      </button>
                    </Form>
                    <Form method="post">
                      <input type="hidden" name="shop" value={s.shop} />
                      <input type="hidden" name="intent" value="downgrade_free" />
                      <button type="submit" style={{ padding: "4px 8px", fontSize: 11, borderRadius: 6, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", cursor: "pointer" }}>
                        降级限流
                      </button>
                    </Form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflowX: "auto" }}>
          <div style={{ padding: "14px 16px", borderBottom: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>📬 公网免费体检 (/check) Waitlist 线索邮箱（最新 50 条）</div>
            <a href="/check" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#4f46e5", fontWeight: 600, textDecoration: "none" }}>
              打开体检落地页 ↗
            </a>
          </div>
          {leads.length === 0 ? (
            <div style={{ padding: "20px 16px", fontSize: 13, color: "#64748b" }}>
              暂无 Waitlist 邮箱线索。把 <code>/check</code> 链接分享到 Reddit / X / 独立站社群后，留邮箱的商家会实时出现在这里。
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#475569" }}>
                  <th style={{ padding: "10px 14px" }}>邮箱</th>
                  <th style={{ padding: "10px 14px" }}>店铺域名</th>
                  <th style={{ padding: "10px 14px" }}>检测关键词</th>
                  <th style={{ padding: "10px 14px" }}>AI 排名</th>
                  <th style={{ padding: "10px 14px" }}>提交时间</th>
                </tr>
              </thead>
              <tbody>
                {leads.map((l) => (
                  <tr key={l.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "10px 14px", fontWeight: 600 }}>{l.email}</td>
                    <td style={{ padding: "10px 14px" }}>{l.storeDomain}</td>
                    <td style={{ padding: "10px 14px", color: "#475569" }}>{l.keyword}</td>
                    <td style={{ padding: "10px 14px" }}>
                      {l.lastRank ? (
                        <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#d1fae5", color: "#065f46" }}>
                          #{l.lastRank}
                        </span>
                      ) : (
                        <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: "#fef2f2", color: "#991b1b" }}>
                          未上榜
                        </span>
                      )}
                    </td>
                    <td style={{ padding: "10px 14px", color: "#64748b", fontSize: 12 }}>
                      {l.createdAt.slice(0, 16).replace("T", " ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, padding: 16 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>🏢 Agency 代理商账号开通与分配（/agency）</div>
            <a href="/agency" target="_blank" rel="noreferrer" style={{ fontSize: 12, color: "#4f46e5", fontWeight: 600, textDecoration: "none" }}>
              打开 Agency 面板 ↗
            </a>
          </div>
          <Form method="post" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
            <input type="hidden" name="intent" value="create_agency" />
            <input
              type="text"
              name="agencyName"
              placeholder="代理商名称（如 Acme Commerce Agency）"
              required
              style={{ flex: "1 1 200px", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
            />
            <input
              type="text"
              name="agencyShops"
              placeholder="绑定店铺域名（逗号分隔，如 store1.myshopify.com, store2.myshopify.com）"
              required
              style={{ flex: "2 1 320px", padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13 }}
            />
            <select
              name="agencyTier"
              defaultValue="STARTER"
              style={{ padding: "8px 10px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 13, background: "#fff" }}
            >
              <option value="STARTER">Starter ($99/mo · 5 店)</option>
              <option value="GROWTH">Growth ($199/mo · 15 店)</option>
              <option value="UNLIMITED">Unlimited ($299/mo · 不限)</option>
            </select>
            <button
              type="submit"
              style={{ padding: "8px 14px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
            >
              + 生成 Agency Key
            </button>
          </Form>
          {agencies.length > 0 && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
              <thead>
                <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#475569" }}>
                  <th style={{ padding: "8px 10px" }}>代理商</th>
                  <th style={{ padding: "8px 10px" }}>Key（脱敏）</th>
                  <th style={{ padding: "8px 10px" }}>绑定店铺</th>
                  <th style={{ padding: "8px 10px" }}>创建时间</th>
                  <th style={{ padding: "8px 10px" }}>操作</th>
                </tr>
              </thead>
              <tbody>
                {agencies.map((a) => (
                  <tr key={a.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "8px 10px", fontWeight: 600 }}>{a.name}</td>
                    <td style={{ padding: "8px 10px", fontFamily: "monospace" }}>{a.apiKeyMasked}</td>
                    <td style={{ padding: "8px 10px", color: "#475569" }}>{a.shopsJson}</td>
                    <td style={{ padding: "8px 10px", color: "#64748b" }}>{a.createdAt.slice(0, 10)}</td>
                    <td style={{ padding: "8px 10px" }}>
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
                        <button type="submit" style={{ padding: "3px 8px", fontSize: 11, borderRadius: 6, border: "1px solid #fecaca", background: "#fef2f2", color: "#991b1b", cursor: "pointer" }}>
                          吊销
                        </button>
                      </Form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}

export const headers: HeadersFunction = () => privatePageHeaders();
