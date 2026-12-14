import { createHash, timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json, redirect } from "@remix-run/node";
import { Form, useActionData, useLoaderData } from "@remix-run/react";
import prisma from "../db.server";

export const meta: MetaFunction = () => [
  { title: "RankPulse Agency Portal — Multi-Store AI Price Guard & White-Label Reports" },
];

function hashToken(raw: string): string {
  return createHash("sha256").update(`rp-agency:${raw}`).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function hashAdminCookieToken(secret: string): string {
  return createHash("sha256").update(`rp-admin:${secret}`).digest("hex");
}

async function resolveAgencyAuth(request: Request) {
  const cookieHeader = request.headers.get("cookie") || "";
  const adminSecret = (process.env.ADMIN_SECRET || "").trim();

  // 若站长已登录 /admin（携带有效 rp_admin_token），直接免密进入超级代理视角
  const adminMatch = cookieHeader.match(/(?:^|;\s*)rp_admin_token=([^;]+)/);
  const adminToken = adminMatch ? decodeURIComponent(adminMatch[1]) : "";
  if (adminToken && adminSecret.length >= 8 && safeEqual(adminToken, hashAdminCookieToken(adminSecret))) {
    return {
      isSuperAdmin: true,
      agency: {
        id: "super-admin",
        name: "RankPulse Agency HQ",
        brandLogoUrl: "",
        shops: [] as string[],
      },
    };
  }

  const match = cookieHeader.match(/(?:^|;\s*)rp_agency_token=([^;]+)/);
  const token = match ? decodeURIComponent(match[1]) : "";
  if (!token) return null;

  if (adminSecret.length >= 8 && safeEqual(token, hashToken(adminSecret))) {
    // 站长超级代理视角：自动管理全部已安装店铺
    return {
      isSuperAdmin: true,
      agency: {
        id: "super-admin",
        name: "RankPulse Agency HQ",
        brandLogoUrl: "",
        shops: [] as string[],
      },
    };
  }

  // 查找匹配的代理商账号（通过 apiKey 哈希匹配）
  const accounts = await prisma.agencyAccount.findMany();
  for (const acc of accounts) {
    if (safeEqual(token, hashToken(acc.apiKey))) {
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
          shops,
        },
      };
    }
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
  const [geoStats, openAlertCounts, recentAlerts] = await Promise.all([
    prisma.productGeoRecord.groupBy({
      by: ["shop"],
      where: { shop: { in: shopNames } },
      _count: { _all: true },
      _avg: { geoScore: true },
    }),
    prisma.hallucinationAlert.groupBy({
      by: ["shop"],
      where: { shop: { in: shopNames }, fixed: false },
      _count: { _all: true },
    }),
    reportShop && shopNames.includes(reportShop)
      ? prisma.hallucinationAlert
          .findMany({
            where: { shop: reportShop },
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
              fixed: true,
              createdAt: true,
            },
          })
          .catch(() =>
            prisma.hallucinationAlert
              .findMany({
                where: { shop: reportShop },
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
              .then((rows) => rows.map((r) => ({ ...r, rawAnswer: "" })))
          )
      : Promise.resolve([]),
  ]);

  const geoMap = new Map(geoStats.map((g) => [g.shop, g]));
  const alertMap = new Map(openAlertCounts.map((a) => [a.shop, a._count._all]));

  const stores = allShops.map((s) => {
    const g = geoMap.get(s.shop);
    return {
      shop: s.shop,
      primaryDomain: s.primaryDomain || s.shop,
      plan: s.plan,
      totalProducts: g?._count._all ?? 0,
      avgScore: Math.round(g?._avg.geoScore ?? 0),
      openAlerts: alertMap.get(s.shop) ?? 0,
      aiQueryCount: s.aiQueryCount,
    };
  });

  return json({
    authorized: true as const,
    isSuperAdmin: auth.isSuperAdmin,
    agency: auth.agency,
    stores,
    reportShop: reportShop && shopNames.includes(reportShop) ? reportShop : "",
    reportAlerts: recentAlerts.map((a) => ({
      ...a,
      createdAt: a.createdAt.toISOString(),
    })),
    generatedAt: new Date().toISOString(),
  });
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const fd = await request.formData();
  const intent = String(fd.get("intent") || "");

  if (intent === "login") {
    const key = String(fd.get("apiKey") || "").trim();
    const adminSecret = (process.env.ADMIN_SECRET || "").trim();
    const isHttps = new URL(request.url).protocol === "https:";

    let valid = false;
    if (adminSecret.length >= 8 && safeEqual(key, adminSecret)) {
      valid = true;
    } else if (key.length >= 8) {
      const found = await prisma.agencyAccount.findUnique({ where: { apiKey: key } });
      if (found) valid = true;
    }

    if (valid) {
      const token = hashToken(key);
      return redirect("/agency", {
        headers: {
          "Set-Cookie": `rp_agency_token=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax;${isHttps ? " Secure;" : ""} Max-Age=86400`,
        },
      });
    }
    await new Promise((r) => setTimeout(r, 800));
    const hint =
      adminSecret.length < 8
        ? "服务端尚未在 Cloud Run 配置有效的 ADMIN_SECRET（需 ≥8 位），请先在 /admin 创建 Agency Key 或配置 ADMIN_SECRET"
        : "密钥不匹配：请确认输入的是 Cloud Run 中的 ADMIN_SECRET 或在 /admin 生成的 rpa_... Agency Key";
    return json({ ok: false, message: hint }, { status: 403 });
  }

  const auth = await resolveAgencyAuth(request);
  if (!auth) return json({ ok: false, message: "Forbidden" }, { status: 403 });

  if (intent === "save_branding" && !auth.isSuperAdmin) {
    const name = String(fd.get("name") || "").trim().slice(0, 80) || "Partner Agency";
    const brandLogoUrl = String(fd.get("brandLogoUrl") || "").trim().slice(0, 300);
    await prisma.agencyAccount.update({
      where: { id: auth.agency.id },
      data: { name, brandLogoUrl },
    });
    return json({ ok: true, message: "已保存白标品牌设置" });
  }

  return json({ ok: false, message: "Unsupported action" }, { status: 400 });
};

export default function AgencyPortal() {
  const data = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  if (!data.authorized) {
    return (
      <div style={{ fontFamily: "system-ui, sans-serif", padding: 48, maxWidth: 420, margin: "60px auto" }}>
        <h2 style={{ marginBottom: 8 }}>🏢 RankPulse Agency 多店铺白标面板</h2>
        <p style={{ color: "#64748b", fontSize: 13, marginBottom: 16 }}>
          面向 Shopify 代理商的多店 AI 价格纠错聚合后台与白标客户报告导出。请输入您的 Agency Key（或站长 ADMIN_SECRET）登录：
        </p>
        {actionData?.message && (
          <div style={{ color: "#991b1b", background: "#fef2f2", padding: "8px 10px", borderRadius: 8, fontSize: 12, marginBottom: 12 }}>
            {actionData.message}
          </div>
        )}
        <Form method="post" action="/agency" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <input type="hidden" name="intent" value="login" />
          <input
            type="password"
            name="apiKey"
            placeholder="输入 Agency Key 或 ADMIN_SECRET"
            required
            style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #cbd5e1", fontSize: 14 }}
          />
          <button
            type="submit"
            style={{ padding: "10px 14px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            进入 Agency 面板
          </button>
        </Form>
      </div>
    );
  }

  const { agency, stores, reportShop, reportAlerts, generatedAt } = data;

  // 白标可打印客户报告视图
  if (reportShop) {
    const storeInfo = stores.find((s) => s.shop === reportShop);
    return (
      <div style={{ fontFamily: "system-ui, sans-serif", maxWidth: 860, margin: "0 auto", padding: "32px 24px", color: "#0f172a" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", borderBottom: "2px solid #0f172a", paddingBottom: 16, marginBottom: 24 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            {agency.brandLogoUrl && (
              <img src={agency.brandLogoUrl} alt={agency.name} style={{ height: 36, objectFit: "contain" }} />
            )}
            <div>
              <div style={{ fontSize: 20, fontWeight: 900 }}>{agency.name}</div>
              <div style={{ fontSize: 12, color: "#64748b" }}>AI Price Accuracy &amp; Search Visibility Audit Report</div>
            </div>
          </div>
          <div style={{ textAlign: "right", fontSize: 12, color: "#475569" }}>
            <div><strong>Client Store:</strong> {storeInfo?.primaryDomain || reportShop}</div>
            <div>Generated: {generatedAt.slice(0, 10)}</div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 12, marginBottom: 24 }}>
          <div style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#f8fafc" }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>Open AI Price/Currency Alerts</div>
            <div style={{ fontSize: 26, fontWeight: 900, color: (storeInfo?.openAlerts ?? 0) > 0 ? "#dc2626" : "#059669" }}>
              {storeInfo?.openAlerts ?? 0}
            </div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#f8fafc" }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>Tracked SKUs</div>
            <div style={{ fontSize: 26, fontWeight: 900 }}>{storeInfo?.totalProducts ?? 0}</div>
          </div>
          <div style={{ padding: 14, borderRadius: 10, border: "1px solid #e2e8f0", background: "#f8fafc" }}>
            <div style={{ fontSize: 12, color: "#64748b" }}>Avg GEO Readiness</div>
            <div style={{ fontSize: 26, fontWeight: 900 }}>{storeInfo?.avgScore ?? 0}/100</div>
          </div>
        </div>

        <h3 style={{ marginBottom: 10 }}>Detected AI Price &amp; Currency Discrepancies</h3>
        {reportAlerts.length === 0 ? (
          <p style={{ color: "#64748b", fontSize: 13 }}>No price or currency discrepancies recorded for this store.</p>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginBottom: 24 }}>
            <thead>
              <tr style={{ background: "#f1f5f9", textAlign: "left" }}>
                <th style={{ padding: "8px 10px" }}>Product</th>
                <th style={{ padding: "8px 10px" }}>Engine</th>
                <th style={{ padding: "8px 10px" }}>Shopify Price</th>
                <th style={{ padding: "8px 10px" }}>AI Claimed</th>
                <th style={{ padding: "8px 10px" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {reportAlerts.map((a) => (
                <tr key={a.id} style={{ borderTop: "1px solid #e2e8f0" }}>
                  <td style={{ padding: "8px 10px", fontWeight: 600 }}>
                    <div>{a.productTitle}</div>
                    {a.rawAnswer && (
                      <div style={{ fontSize: 11, fontWeight: 400, color: "#475569", marginTop: 4, background: "#f8fafc", padding: "6px 8px", borderRadius: 6, border: "1px solid #e2e8f0" }}>
                        <strong>AI Evidence:</strong> {a.rawAnswer.slice(0, 260)}
                        {a.rawAnswer.length > 260 ? "…" : ""}
                      </div>
                    )}
                  </td>
                  <td style={{ padding: "8px 10px" }}>{a.engine}</td>
                  <td style={{ padding: "8px 10px" }}>{a.verifiedValue}</td>
                  <td style={{ padding: "8px 10px", color: a.fixed ? "#475569" : "#b91c1c", fontWeight: 600 }}>{a.aiClaimedValue}</td>
                  <td style={{ padding: "8px 10px" }}>{a.fixed ? "✓ Verified Closed" : "⚠ Open"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        <div style={{ display: "flex", gap: 12 }}>
          <button
            type="button"
            onClick={() => window.print()}
            style={{ padding: "10px 18px", borderRadius: 8, border: "none", background: "#0f172a", color: "#fff", fontWeight: 700, cursor: "pointer" }}
          >
            🖨 打印 / 另存为 PDF 客户报告
          </button>
          <a
            href="/agency"
            style={{ padding: "10px 18px", borderRadius: 8, border: "1px solid #cbd5e1", color: "#0f172a", textDecoration: "none", fontWeight: 600 }}
          >
            ← 返回多店铺总览
          </a>
        </div>
      </div>
    );
  }

  const totalOpenAlerts = stores.reduce((sum, s) => sum + s.openAlerts, 0);

  return (
    <div style={{ fontFamily: "system-ui, sans-serif", background: "#f8fafc", minHeight: "100vh", padding: "28px 32px", color: "#0f172a" }}>
      <div style={{ maxWidth: 1120, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 22 }}>🏢 {agency.name} — Multi-Store Price Error Guard</h1>
            <div style={{ fontSize: 13, color: "#64748b", marginTop: 4 }}>
              管理 {stores.length} 家 Shopify 客户店铺 · 当前共有{" "}
              <strong style={{ color: totalOpenAlerts > 0 ? "#dc2626" : "#059669" }}>{totalOpenAlerts} 条</strong>{" "}
              待处理 AI 价格错报告警
            </div>
          </div>
          <a href="/admin" style={{ fontSize: 12, color: "#4f46e5", fontWeight: 600, textDecoration: "none" }}>
            站长风控后台 ↗
          </a>
        </div>

        {/* Agency 按店铺数阶梯计费与扩容条 */}
        <div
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
              💼 Agency White-Label Tiers · Current Seats: {stores.length} Store(s)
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
            升级代理商席位 / 开通白标计费 →
          </a>
        </div>

        <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: 12, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#f1f5f9", textAlign: "left", color: "#475569" }}>
                <th style={{ padding: "12px 14px" }}>客户店铺</th>
                <th style={{ padding: "12px 14px" }}>套餐</th>
                <th style={{ padding: "12px 14px" }}>待处理价格告警</th>
                <th style={{ padding: "12px 14px" }}>已同步 SKU</th>
                <th style={{ padding: "12px 14px" }}>平均 GEO 分</th>
                <th style={{ padding: "12px 14px" }}>白标客户报告</th>
              </tr>
            </thead>
            <tbody>
              {stores.map((s) => (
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
                      📄 导出白标报告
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
