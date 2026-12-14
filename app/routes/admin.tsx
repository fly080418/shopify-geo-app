import { timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, useActionData, useLoaderData } from "@remix-run/react";
import prisma from "../db.server";
import {
  AI_QUERY_LIMITS,
  IMAGE_GEN_LIMITS,
  PLAN_LIMITS,
} from "../shopify.server";

function checkAdminAuth(request: Request): boolean {
  const secret = process.env.ADMIN_SECRET;
  // 安全红线：未配置 ADMIN_SECRET 环境变量时默认拒绝一切访问，并使用恒定时间比对防时序攻击
  if (!secret || secret.trim().length < 8) return false;
  const url = new URL(request.url);
  const provided =
    request.headers.get("x-admin-secret") || url.searchParams.get("key") || "";
  if (provided.length !== secret.length) return false;
  return timingSafeEqual(Buffer.from(provided), Buffer.from(secret));
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  if (!checkAdminAuth(request)) {
    return json({ authorized: false as const }, { status: 403 });
  }

  const shops = await prisma.shopSettings.findMany({
    orderBy: { updatedAt: "desc" },
  });

  const [totalRanks, totalTraffic, totalAlerts] = await Promise.all([
    prisma.rankHistory.count().catch(() => 0),
    prisma.aiTrafficEvent.count().catch(() => 0),
    prisma.hallucinationAlert.count().catch(() => 0),
  ]);

  const totalTextOps = shops.reduce((s, x) => s + x.optimizedCount, 0);
  const totalImages = shops.reduce((s, x) => s + x.imageGenCount, 0);
  const totalQueries = shops.reduce((s, x) => s + x.aiQueryCount, 0);
  const paidShops = shops.filter((s) => s.plan !== "FREE").length;

  // 预估 API 成本（人民币估算：文字 ¥0.01/次、2K图 ¥0.22/张、联网查询 ¥0.04/次）
  const estCostCny = Number(
    (totalTextOps * 0.01 + totalImages * 0.22 + totalQueries * 0.04).toFixed(2)
  );
  const estCostUsd = Number((estCostCny / 7.2).toFixed(2));

  return json({
    authorized: true as const,
    summary: {
      totalShops: shops.length,
      paidShops,
      totalTextOps,
      totalImages,
      totalQueries,
      totalRanks,
      totalTraffic,
      totalAlerts,
      estCostCny,
      estCostUsd,
    },
    shops: shops.map((s) => ({
      shop: s.shop,
      plan: s.plan,
      optimizedCount: s.optimizedCount,
      optimizedLimit: PLAN_LIMITS[s.plan] ?? 5,
      imageGenCount: s.imageGenCount,
      imageGenLimit: (IMAGE_GEN_LIMITS[s.plan] ?? 2) + s.extraImageCredits,
      aiQueryCount: s.aiQueryCount,
      aiQueryLimit: AI_QUERY_LIMITS[s.plan] ?? 5,
      extraImageCredits: s.extraImageCredits,
      updatedAt: s.updatedAt.toISOString(),
    })),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  if (!checkAdminAuth(request)) {
    return json({ ok: false, message: "Forbidden" }, { status: 403 });
  }
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");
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
      <div style={{ fontFamily: "system-ui, sans-serif", padding: 48, textAlign: "center" }}>
        <h2>403 Forbidden</h2>
        <p style={{ color: "#64748b" }}>
          请在 URL 后附带站长密钥：<code>?key=YOUR_ADMIN_SECRET</code>
        </p>
      </div>
    );
  }

  const { summary, shops } = data;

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
          <div style={{ fontSize: 12, background: "#fef3c7", color: "#92400e", padding: "6px 12px", borderRadius: 999, fontWeight: 700 }}>
            预估累计 API 成本：¥{summary.estCostCny}（≈ ${summary.estCostUsd}）
          </div>
        </div>

        {actionData?.message && (
          <div style={{ padding: "10px 14px", borderRadius: 10, background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#065f46", fontSize: 13, fontWeight: 600 }}>
            ✓ {actionData.message}
          </div>
        )}

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          {[
            { label: "总安装店铺 / 付费店", value: `${summary.totalShops} / ${summary.paidShops}` },
            { label: "文字 GEO 优化总次", value: summary.totalTextOps },
            { label: "2K 生图总张数", value: summary.totalImages },
            { label: "联网排名/幻觉查询", value: summary.totalQueries },
            { label: "历史排名 / 幻觉告警", value: `${summary.totalRanks} / ${summary.totalAlerts}` },
            { label: "记录的 AI 流量事件", value: summary.totalTraffic },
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
                <th style={{ padding: "12px 14px" }}>2K 生图</th>
                <th style={{ padding: "12px 14px" }}>联网查询</th>
                <th style={{ padding: "12px 14px" }}>加购图包</th>
                <th style={{ padding: "12px 14px" }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {shops.map((s) => (
                <tr key={s.shop} style={{ borderTop: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "12px 14px", fontWeight: 600 }}>{s.shop}</td>
                  <td style={{ padding: "12px 14px" }}>
                    <span style={{ padding: "2px 8px", borderRadius: 999, fontSize: 11, fontWeight: 700, background: s.plan === "PRO" ? "#ede9fe" : s.plan === "STARTER" ? "#d1fae5" : "#f1f5f9", color: s.plan === "PRO" ? "#5b21b6" : s.plan === "STARTER" ? "#065f46" : "#475569" }}>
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
                  <td style={{ padding: "12px 14px" }}>+{s.extraImageCredits}</td>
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
      </div>
    </div>
  );
}
