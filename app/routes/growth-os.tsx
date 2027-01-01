import { useState } from "react";
import type { ActionFunctionArgs, HeadersFunction, LoaderFunctionArgs, MetaFunction } from "@remix-run/node";
import { json } from "@remix-run/node";
import { Form, useActionData, useLoaderData, useNavigation } from "@remix-run/react";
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
import {
  deleteMonitorSchedule,
  listMonitorSchedules,
  runFullGrowthOs,
  saveMonitorSchedule,
  type GrowthOsFullRunResult,
} from "../services/growth-os.server";

export const meta: MetaFunction = () => [
  { title: "RankPulse Growth OS — Protected Internal Console" },
  { name: "robots", content: "noindex, nofollow" },
];

export const headers: HeadersFunction = () => privatePageHeaders();

function builderAdminToken(secret: string): string {
  return sha256Hex(`rp-builder-admin:${secret}`);
}

async function resolveAuth(request: Request) {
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
      account: { id: acc.id, name: acc.name, tier: acc.tier || "GROWTH_OS" },
    };
  }
  return null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const auth = await resolveAuth(request);
  return json({
    authenticated: Boolean(auth),
    account: auth?.account ?? null,
    schedules: auth ? await listMonitorSchedules() : [],
  });
};

type ActionResult =
  | { ok: true; intent: "login" | "logout" | "save_schedule" | "delete_schedule"; message?: string }
  | { ok: true; intent: "run"; result: GrowthOsFullRunResult }
  | { ok: false; error: string };

export const action = async ({ request }: ActionFunctionArgs) => {
  const form = await request.formData();
  const intent = String(form.get("intent") || "run");

  if (intent === "logout") {
    return json<ActionResult>(
      { ok: true, intent: "logout" },
      { headers: { "Set-Cookie": "rp_builder_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" } },
    );
  }

  if (intent === "login") {
    const ip = getTrustedClientIp(request);
    if (!authLoginLimiter.consume(`growth-os:${ip}`, 20, 60_000).allowed) {
      return json<ActionResult>({ ok: false, error: "登录尝试过于频繁，请稍后再试。" }, { status: 429 });
    }
    const secret = String(form.get("secret") || "").trim();
    const adminSecret = configuredAdminSecret();
    if (adminSecret && safeEqualText(secret, adminSecret)) {
      const token = builderAdminToken(adminSecret);
      return json<ActionResult>(
        { ok: true, intent: "login" },
        { headers: { "Set-Cookie": `rp_builder_token=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` } },
      );
    }
    const hashed = agencyApiKeyHash(secret);
    const acc = await prisma.agencyAccount
      .findFirst({ where: { OR: [{ apiKey: secret }, { apiKey: hashed }] } })
      .catch(() => null);
    if (acc) {
      return json<ActionResult>(
        { ok: true, intent: "login" },
        { headers: { "Set-Cookie": `rp_builder_token=${acc.apiKey}; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000` } },
      );
    }
    return json<ActionResult>({ ok: false, error: "密钥无效，请使用超管密钥或已授权的子账号密钥登录。" }, { status: 401 });
  }

  // 所有业务操作严格要求已登录（未登录返回 401）
  const auth = await resolveAuth(request);
  if (!auth) {
    return json<ActionResult>({ ok: false, error: "未登录，禁止调用内部引擎接口。" }, { status: 401 });
  }

  if (intent === "save_schedule") {
    try {
      const domain = String(form.get("domain") || "").trim();
      const brand = String(form.get("brand") || "").trim();
      const category = String(form.get("category") || "").trim();
      const market = String(form.get("market") || "US / EU / UK").trim();
      const freqRaw = String(form.get("frequency") || "weekly");
      const frequency = freqRaw === "daily" || freqRaw === "off" ? freqRaw : "weekly";
      const alertEmail = String(form.get("alertEmail") || "").trim();
      const socialWebhookUrl = String(form.get("socialWebhookUrl") || "").trim();
      const deployWebhookUrl = String(form.get("deployWebhookUrl") || "").trim();
      const saved = await saveMonitorSchedule({
        domain,
        brand,
        category,
        market,
        frequency,
        alertEmail,
        socialWebhookUrl,
        deployWebhookUrl,
      });
      return json<ActionResult>({
        ok: true,
        intent: "save_schedule",
        message: `已保存 ${saved.domain} 定时监控（频率：${saved.frequency === "daily" ? "每天一次" : saved.frequency === "weekly" ? "每周一次" : "已关闭"}）。`,
      });
    } catch (err) {
      return json<ActionResult>({ ok: false, error: err instanceof Error ? err.message : "保存失败" }, { status: 400 });
    }
  }

  if (intent === "delete_schedule") {
    const domain = String(form.get("domain") || "").trim();
    if (domain) await deleteMonitorSchedule(domain);
    return json<ActionResult>({ ok: true, intent: "delete_schedule", message: `已移除 ${domain} 的定时监控配置。` });
  }

  if (intent === "run") {
    const domain = String(form.get("domain") || "").trim();
    const brand = String(form.get("brand") || "").trim();
    const category = String(form.get("category") || "").trim();
    const market = String(form.get("market") || "US / EU / UK").trim();
    const geoMode = String(form.get("geoMode") || "global") === "cn" ? "cn" : "global";
    const alertEmail = String(form.get("alertEmail") || "").trim();
    const outreachEmail = String(form.get("outreachEmail") || "").trim();
    const socialWebhookUrl = String(form.get("socialWebhookUrl") || "").trim();
    const deployWebhookUrl = String(form.get("deployWebhookUrl") || "").trim();
    const githubRepo = String(form.get("githubRepo") || "").trim();
    const githubBranch = String(form.get("githubBranch") || "main").trim();
    const githubToken = String(form.get("githubToken") || "").trim();
    const shopifyDomain = String(form.get("shopifyDomain") || "").trim();
    const shopifyAccessToken = String(form.get("shopifyAccessToken") || "").trim();
    try {
      const result = await runFullGrowthOs({
        domain,
        brand,
        category,
        market,
        geoMode,
        alertEmail,
        outreachEmail,
        socialWebhookUrl,
        deployWebhookUrl,
        githubRepo,
        githubBranch,
        githubToken,
        shopifyDomain,
        shopifyAccessToken,
      });
      return json<ActionResult>({ ok: true, intent: "run", result });
    } catch (err) {
      return json<ActionResult>(
        { ok: false, error: err instanceof Error ? err.message : "运行失败，请检查域名格式。" },
        { status: 400 },
      );
    }
  }

  return json<ActionResult>({ ok: false, error: "未知操作" }, { status: 400 });
};

function CopyBlock({ title, content }: { title: string; content: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ border: "1px solid #e2e8f0", borderRadius: 10, padding: 14, background: "#fff", marginBottom: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <strong style={{ fontSize: 14, color: "#0f172a" }}>{title}</strong>
        <button
          type="button"
          onClick={() => {
            navigator.clipboard?.writeText(content);
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }}
          style={{
            padding: "4px 10px",
            fontSize: 12,
            borderRadius: 6,
            border: "1px solid #cbd5e1",
            background: copied ? "#dcfce7" : "#f8fafc",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          {copied ? "已复制 ✓" : "一键复制"}
        </button>
      </div>
      <pre
        style={{
          margin: 0,
          whiteSpace: "pre-wrap",
          wordBreak: "break-word",
          fontSize: 12.5,
          lineHeight: 1.55,
          color: "#334155",
          background: "#f8fafc",
          padding: 12,
          borderRadius: 8,
          maxHeight: 320,
          overflow: "auto",
        }}
      >
        {content}
      </pre>
    </div>
  );
}

export default function GrowthOsPage() {
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const nav = useNavigation();
  const isSubmitting = nav.state === "submitting";
  const [tab, setTab] = useState<"skills52" | "audit" | "optimize" | "social" | "ads" | "monitor">("skills52");
  const [moduleFilter, setModuleFilter] = useState<string>("ALL");

  const loggedIn =
    (loaderData.authenticated && !(actionData?.ok && actionData.intent === "logout")) ||
    Boolean(actionData?.ok && actionData.intent === "login");

  const runResult = actionData?.ok && actionData.intent === "run" ? actionData.result : null;

  if (!loggedIn) {
    return (
      <div style={{ minHeight: "100vh", background: "#0f172a", display: "flex", alignItems: "center", justifyContent: "center", padding: 20, fontFamily: "system-ui, sans-serif" }}>
        <div style={{ width: "100%", maxWidth: 420, background: "#fff", borderRadius: 14, padding: 28, boxShadow: "0 20px 50px rgba(0,0,0,0.35)" }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#2563eb", letterSpacing: 1, marginBottom: 6 }}>INTERNAL PROTECTED WORKSPACE</div>
          <h1 style={{ margin: "0 0 8px", fontSize: 22, color: "#0f172a" }}>RankPulse Growth OS</h1>
          <p style={{ margin: "0 0 18px", fontSize: 13.5, color: "#475569", lineHeight: 1.5 }}>
            完整 GEO 引擎 · 持续优化 · 运维监控 · 自媒体运营 · 广告投流控制台。未登录禁止访问。
          </p>
          {actionData && !actionData.ok && (
            <div style={{ marginBottom: 14, padding: "10px 12px", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 13 }}>
              {actionData.error}
            </div>
          )}
          <Form method="post">
            <input type="hidden" name="intent" value="login" />
            <label style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#334155", marginBottom: 6 }}>
              管理员密钥 / 子账号 Key（rpb_...）
            </label>
            <input
              type="password"
              name="secret"
              required
              placeholder="输入 ADMIN_SECRET 或 rpb_..."
              style={{ width: "100%", boxSizing: "border-box", padding: "10px 12px", borderRadius: 8, border: "1px solid #cbd5e1", marginBottom: 14, fontSize: 14 }}
            />
            <button
              type="submit"
              disabled={isSubmitting}
              style={{ width: "100%", padding: "11px 16px", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}
            >
              {isSubmitting ? "验证中..." : "登录控制台"}
            </button>
          </Form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: "100vh", background: "#f1f5f9", fontFamily: "system-ui, sans-serif", color: "#0f172a" }}>
      <header style={{ background: "#0f172a", color: "#fff", padding: "14px 24px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <div>
          <span style={{ fontWeight: 700, fontSize: 16 }}>RankPulse Growth OS</span>
          <span style={{ marginLeft: 10, fontSize: 12, padding: "2px 8px", borderRadius: 99, background: "#1e293b", color: "#93c5fd" }}>
            内部全自动总控 · 不对外暴露
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span style={{ fontSize: 12.5, color: "#cbd5e1" }}>{loaderData.account?.name ?? "Authorized"}</span>
          <Form method="post">
            <input type="hidden" name="intent" value="logout" />
            <button type="submit" style={{ padding: "5px 10px", fontSize: 12, borderRadius: 6, border: "1px solid #475569", background: "transparent", color: "#e2e8f0", cursor: "pointer" }}>
              退出登录
            </button>
          </Form>
        </div>
      </header>

      <main style={{ maxWidth: 1120, margin: "0 auto", padding: "24px 18px 60px" }}>
        <section style={{ background: "#fff", borderRadius: 12, padding: 20, border: "1px solid #e2e8f0", marginBottom: 20 }}>
          <h2 style={{ margin: "0 0 12px", fontSize: 17 }}>一键启动全自动 4 大引擎（检测 + 优化 + 自媒体 + 投流监控）</h2>
          {actionData && !actionData.ok && (
            <div style={{ marginBottom: 12, padding: "10px 12px", borderRadius: 8, background: "#fef2f2", color: "#b91c1c", fontSize: 13 }}>
              {actionData.error}
            </div>
          )}
          <Form method="post" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12, alignItems: "end" }}>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>目标域名 *</label>
              <input name="domain" required placeholder="例如 rankpulsegeo.com" defaultValue={runResult?.audit.domain || ""} style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>品牌名称</label>
              <input name="brand" placeholder="例如 RankPulse" defaultValue={runResult?.audit.brand || ""} style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>所属类目</label>
              <input name="category" placeholder="例如 Shopify GEO & Compliance" defaultValue={runResult?.audit.category || ""} style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>GEO 区域模式</label>
              <select name="geoMode" defaultValue={runResult?.social.mode || "global"} style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff" }}>
                <option value="global">海外 GEO 模式（X / LinkedIn / YouTube / 4引擎）</option>
                <option value="cn">国内 GEO 模式（公众号 / 知乎 / 头条 / 小红书 / 抖音）</option>
              </select>
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>目标市场</label>
              <input name="market" placeholder="US / EU / UK" defaultValue={runResult?.audit.market || "US / EU / UK"} style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>运维告警邮箱（自动发信）</label>
              <input name="alertEmail" type="email" placeholder="ops@yourdomain.com" style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>外联媒体邮箱（自动发信）</label>
              <input name="outreachEmail" placeholder="editor@site.com（多个逗号隔开）" style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>社媒/广告分发 Webhook（自动推送）</label>
              <input name="socialWebhookUrl" placeholder="https://hook.make.com/..." style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>CI/部署 Webhook（可选）</label>
              <input name="deployWebhookUrl" placeholder="https://api.github.com/..." style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>通道 A：GitHub 仓库（自动写补丁）</label>
              <input name="githubRepo" placeholder="owner/repo" style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>GitHub 分支</label>
              <input name="githubBranch" defaultValue="main" placeholder="main / web-dev" style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>GitHub Token（仅当次使用不落盘）</label>
              <input name="githubToken" type="password" placeholder="ghp_..." style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>通道 B：Shopify 店铺域名</label>
              <input name="shopifyDomain" placeholder="mystore.myshopify.com" style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Shopify Admin Token（不落盘）</label>
              <input name="shopifyAccessToken" type="password" placeholder="shpat_..." style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1" }} />
            </div>
            <div>
              <label style={{ display: "block", fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>定时监控频率（用户自配）</label>
              <select name="frequency" defaultValue="weekly" style={{ width: "100%", boxSizing: "border-box", padding: "9px 11px", borderRadius: 8, border: "1px solid #cbd5e1", background: "#fff" }}>
                <option value="daily">每天自动巡检一次</option>
                <option value="weekly">每周自动巡检一次</option>
                <option value="off">仅手动运行（关闭定时）</option>
              </select>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="submit"
                name="intent"
                value="run"
                disabled={isSubmitting}
                style={{ flex: 1, padding: "10px 14px", borderRadius: 8, border: "none", background: "#2563eb", color: "#fff", fontWeight: 700, cursor: "pointer" }}
              >
                {isSubmitting ? "执行中..." : "立即全自动运行 →"}
              </button>
              <button
                type="submit"
                name="intent"
                value="save_schedule"
                disabled={isSubmitting}
                style={{ padding: "10px 12px", borderRadius: 8, border: "1px solid #0f172a", background: "#fff", color: "#0f172a", fontWeight: 600, cursor: "pointer" }}
              >
                保存定时
              </button>
            </div>
          </Form>
          {actionData?.ok && (actionData.intent === "save_schedule" || actionData.intent === "delete_schedule") && actionData.message && (
            <div style={{ marginTop: 12, padding: "9px 12px", borderRadius: 8, background: "#dcfce7", color: "#166534", fontSize: 13 }}>
              ✅ {actionData.message}
            </div>
          )}
          {loaderData.schedules.length > 0 && (
            <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid #e2e8f0" }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: "#334155", marginBottom: 8 }}>
                已配置的定时持续监控队列（{loaderData.schedules.length}）
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                {loaderData.schedules.map((sc) => (
                  <div key={sc.domain} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, padding: "8px 10px", borderRadius: 8, background: "#f8fafc", fontSize: 12.5 }}>
                    <span>
                      <strong>{sc.domain}</strong> · 频率：{sc.frequency === "daily" ? "每天一次" : sc.frequency === "weekly" ? "每周一次" : "已关闭"}
                      {sc.alertEmail ? ` · 告警邮箱：${sc.alertEmail}` : ""}
                      {sc.nextRunAt ? ` · 下次：${sc.nextRunAt.slice(0, 16).replace("T", " ")} UTC` : ""}
                    </span>
                    <Form method="post">
                      <input type="hidden" name="intent" value="delete_schedule" />
                      <input type="hidden" name="domain" value={sc.domain} />
                      <button type="submit" style={{ padding: "3px 8px", fontSize: 11.5, borderRadius: 6, border: "1px solid #cbd5e1", background: "#fff", color: "#b91c1c", cursor: "pointer" }}>
                        移除
                      </button>
                    </Form>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {runResult && (
          <>
            <section style={{ background: "#fff", borderRadius: 12, padding: 16, border: "1px solid #cbd5e1", marginBottom: 18 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
                <strong style={{ fontSize: 14.5 }}>⚡ 全流程自动执行回执（6 步真实流水线）</strong>
                <button
                  type="button"
                  onClick={() => {
                    const blob = new Blob([runResult.googleAdsCsv], { type: "text/csv;charset=utf-8;" });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = `${runResult.audit.domain}-google-ads.csv`;
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                  style={{ padding: "6px 12px", fontSize: 12.5, borderRadius: 6, border: "1px solid #2563eb", background: "#eff6ff", color: "#1d4ed8", fontWeight: 600, cursor: "pointer" }}
                >
                  下载 Google Ads 可导入 CSV ↓
                </button>
              </div>
              <div style={{ display: "grid", gap: 6 }}>
                {runResult.executionLog.map((item, idx) => (
                  <div key={idx} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 8, background: "#f8fafc", fontSize: 13 }}>
                    <span>
                      <strong>{item.step}</strong> — {item.detail}
                    </span>
                    <span
                      style={{
                        flexShrink: 0,
                        padding: "2px 8px",
                        borderRadius: 99,
                        fontSize: 11.5,
                        fontWeight: 700,
                        background:
                          item.status === "EXECUTED" || item.status === "SENT"
                            ? "#dcfce7"
                            : item.status === "FAILED"
                              ? "#fee2e2"
                              : "#e2e8f0",
                        color:
                          item.status === "EXECUTED" || item.status === "SENT"
                            ? "#166534"
                            : item.status === "FAILED"
                              ? "#991b1b"
                              : "#475569",
                      }}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 18 }}>
              <div style={{ background: "#fff", padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 12, color: "#64748b" }}>GEO 技术综合分</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: runResult.audit.score >= 80 ? "#16a34a" : "#d97706" }}>
                  {runResult.audit.score}/100
                </div>
              </div>
              <div style={{ background: "#fff", padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 12, color: "#64748b" }}>40 分 QA 门禁</div>
                <div style={{ fontSize: 26, fontWeight: 800, color: runResult.optimize.qaReport.verdict === "PASS" ? "#16a34a" : "#dc2626" }}>
                  {runResult.optimize.qaReport.total}/40
                </div>
              </div>
              <div style={{ background: "#fff", padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 12, color: "#64748b" }}>待修复问题项</div>
                <div style={{ fontSize: 26, fontWeight: 800 }}>{runResult.audit.issues.length}</div>
              </div>
              <div style={{ background: "#fff", padding: 14, borderRadius: 10, border: "1px solid #e2e8f0" }}>
                <div style={{ fontSize: 12, color: "#64748b" }}>历史监控次数</div>
                <div style={{ fontSize: 26, fontWeight: 800 }}>第 {runResult.adsMonitor.monitor.runCount} 次</div>
              </div>
            </div>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 16 }}>
              {(
                [
                  ["skills52", `0. 52 Skills 全量执行矩阵 (${runResult.skills52.length}/52)`],
                  ["audit", "1. 全自动检测"],
                  ["optimize", "2. 持续优化 & QA 门禁"],
                  ["social", "3. 自媒体 & 站外外联"],
                  ["ads", "4. 广告投流 & UTM"],
                  ["monitor", "5. 运维监控 & 回归告警"],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTab(key)}
                  style={{
                    padding: "8px 14px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    background: tab === key ? "#0f172a" : "#fff",
                    color: tab === key ? "#fff" : "#0f172a",
                    fontWeight: 600,
                    fontSize: 13,
                    cursor: "pointer",
                  }}
                >
                  {label}
                </button>
              ))}
            </div>

            {tab === "skills52" && (
              <div style={{ background: "#fff", borderRadius: 12, padding: 16, border: "1px solid #e2e8f0" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 10, marginBottom: 14 }}>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {[
                      "ALL",
                      "1. AI 搜索与 GEO 专项",
                      "2. 技术 SEO 与基建体检",
                      "3. 内容创作与 40 分质检",
                      "4. 增长策略与架构规划",
                      "5. 站外信源与社媒分发",
                      "6. 持续监控与效果归因",
                    ].map((mod) => (
                      <button
                        key={mod}
                        type="button"
                        onClick={() => setModuleFilter(mod)}
                        style={{
                          padding: "5px 10px",
                          fontSize: 12,
                          borderRadius: 6,
                          border: "1px solid #cbd5e1",
                          background: moduleFilter === mod ? "#2563eb" : "#f8fafc",
                          color: moduleFilter === mod ? "#fff" : "#334155",
                          cursor: "pointer",
                        }}
                      >
                        {mod === "ALL" ? `全部 (${runResult.skills52.length})` : mod}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const blob = new Blob([JSON.stringify(runResult.skills52, null, 2)], { type: "application/json;charset=utf-8;" });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement("a");
                      a.href = url;
                      a.download = `${runResult.audit.domain}-52-skills-report.json`;
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    style={{ padding: "6px 12px", fontSize: 12, borderRadius: 6, border: "1px solid #0f172a", background: "#0f172a", color: "#fff", cursor: "pointer" }}
                  >
                    导出 52-Skill 完整报告 JSON ↓
                  </button>
                </div>

                <div style={{ display: "grid", gap: 8 }}>
                  {runResult.skills52
                    .filter((s) => moduleFilter === "ALL" || s.module === moduleFilter)
                    .map((s) => (
                      <div key={s.id} style={{ border: "1px solid #e2e8f0", borderRadius: 8, padding: "10px 12px", background: "#f8fafc" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 4 }}>
                          <div>
                            <strong style={{ fontSize: 13.5 }}>{s.name}</strong>
                            <span style={{ marginLeft: 8, fontSize: 11.5, color: "#64748b" }}>({s.id} · {s.module})</span>
                          </div>
                          <span
                            style={{
                              padding: "2px 8px",
                              borderRadius: 99,
                              fontSize: 11,
                              fontWeight: 700,
                              background:
                                s.status === "PASS"
                                  ? "#dcfce7"
                                  : s.status === "DEPLOYED"
                                    ? "#bbf7d0"
                                    : s.status === "PATCH_READY"
                                      ? "#dbeafe"
                                      : "#fef3c7",
                              color:
                                s.status === "PASS"
                                  ? "#166534"
                                  : s.status === "DEPLOYED"
                                    ? "#14532d"
                                    : s.status === "PATCH_READY"
                                      ? "#1e40af"
                                      : "#92400e",
                            }}
                          >
                            {s.status}
                          </span>
                        </div>
                        <div style={{ fontSize: 12.5, color: "#334155", marginBottom: 3 }}>检测结论：{s.finding}</div>
                        <div style={{ fontSize: 12, color: "#0f172a", background: "#fff", padding: "6px 8px", borderRadius: 6, border: "1px solid #e2e8f0" }}>
                          自动产出：{s.autoOutput}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {tab === "audit" && (
              <div>
                <CopyBlock
                  title="核心抓包指标与问题队列"
                  content={JSON.stringify({ metrics: runResult.audit.metrics, issues: runResult.audit.issues }, null, 2)}
                />
                <CopyBlock title="8 条买家真实提问词（可用于 Perplexity / ChatGPT 复测）" content={runResult.audit.buyerPrompts.join("\n")} />
              </div>
            )}

            {tab === "optimize" && (
              <div>
                <CopyBlock title="1) robots.txt 补丁（放行 AI 爬虫）" content={runResult.optimize.robotsTxt} />
                <CopyBlock title="2) /llms.txt 官方目录" content={runResult.optimize.llmsTxt} />
                <CopyBlock title="3) 退货与运费 JSON-LD" content={runResult.optimize.policyJsonLd} />
                <CopyBlock title="4) Answer-First 竞品对比页（已通过 40 分 QA 门禁）" content={runResult.optimize.comparisonPageMd} />
                <CopyBlock title="5) ChatGPT 商家档案认领包" content={runResult.optimize.chatgptProfileMd} />
              </div>
            )}

            {tab === "social" && (
              <div>
                <div style={{ background: "#fff", borderRadius: 10, padding: 14, border: "1px solid #e2e8f0", marginBottom: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                    <strong style={{ fontSize: 14 }}>📅 3 周错峰多角度排期表（按 page-to-social-posts 规范，含独立 UTM）</strong>
                    <button
                      type="button"
                      onClick={() => {
                        const blob = new Blob([runResult.social.socialScheduleCsv], { type: "text/csv;charset=utf-8;" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `${runResult.audit.domain}-social-schedule.csv`;
                        a.click();
                        URL.revokeObjectURL(url);
                      }}
                      style={{ padding: "5px 11px", fontSize: 12, borderRadius: 6, border: "1px solid #2563eb", background: "#eff6ff", color: "#1d4ed8", fontWeight: 600, cursor: "pointer" }}
                    >
                      下载排期与审核表 CSV ↓
                    </button>
                  </div>
                  <div style={{ display: "grid", gap: 6 }}>
                    {runResult.social.schedulePlan.map((row) => (
                      <div key={row.angleId} style={{ padding: "8px 10px", borderRadius: 8, background: "#f8fafc", fontSize: 12.5 }}>
                        <strong>{row.week} · {row.platform}</strong>（{row.angleType} / <code>{row.angleId}</code>）
                        <div style={{ color: "#475569", marginTop: 2 }}>规则：{row.ruleNote} · 链接：{row.utmUrl}</div>
                      </div>
                    ))}
                  </div>
                </div>
                {runResult.social.mode === "cn" && (
                  <>
                    <CopyBlock title="微信公众号深度对比长文（打通腾讯元宝 & 微信 AI 搜索）" content={runResult.social.wechatArticle} />
                    <CopyBlock title="今日头条实操图文（打通豆包 AI 信源）" content={runResult.social.toutiaoPost} />
                  </>
                )}
                <CopyBlock title="X (Twitter) 拆解帖" content={runResult.social.xThread} />
                <CopyBlock title="LinkedIn 创始人复盘" content={runResult.social.linkedInPost} />
                <CopyBlock title="YouTube Shorts 60 秒脚本" content={runResult.social.youtubeShort} />
                <CopyBlock title="小红书强真人感笔记（无外链、防风控）" content={runResult.social.xiaohongshuPost} />
                <CopyBlock title="抖音 45 秒口播脚本" content={runResult.social.douyinScript} />
                <CopyBlock title="知乎短回答（防 AI 标记）" content={runResult.social.zhihuAnswer} />
                <CopyBlock title="Best-Of 榜单站外外联邮件" content={runResult.social.bestOfOutreach} />
                <CopyBlock title="付费发稿防割 GO / NO-GO 审核单" content={runResult.social.paidEvalChecklist} />
              </div>
            )}

            {tab === "ads" && (
              <div>
                <CopyBlock title="全渠道广告投流测款包（Google / Meta / TikTok / 抖音 DOU+）" content={runResult.adsMonitor.adsPackMd} />
                <CopyBlock title="UTM 追踪链接清单" content={JSON.stringify(runResult.adsMonitor.utmLinks, null, 2)} />
              </div>
            )}

            {tab === "monitor" && (
              <div>
                <div style={{ background: "#fff", borderRadius: 10, padding: 14, border: "1px solid #e2e8f0", marginBottom: 14 }}>
                  <strong style={{ display: "block", fontSize: 14, marginBottom: 10 }}>
                    🤖 多引擎 AI 实时引用监控（Perplexity / ChatGPT / Google AIO / DeepSeek）
                  </strong>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 10 }}>
                    {(runResult.adsMonitor.monitor.history[runResult.adsMonitor.monitor.history.length - 1]?.aiChecks || []).map((c) => (
                      <div key={c.engine} style={{ padding: 10, borderRadius: 8, background: "#f8fafc", border: "1px solid #e2e8f0", fontSize: 12.5 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                          <strong style={{ textTransform: "uppercase" }}>{c.engine}</strong>
                          <span style={{ fontWeight: 700, color: c.mentioned ? "#166534" : c.error ? "#92400e" : "#b91c1c" }}>
                            {c.mentioned ? (c.rank ? `第 #${c.rank} 位` : "已提及") : c.error ? "Key未配/超时" : "未提及"}
                          </span>
                        </div>
                        <div style={{ color: "#475569" }}>引用链接数：{c.citationsCount}</div>
                        {c.error && <div style={{ color: "#92400e", marginTop: 2, fontSize: 11.5 }}>{c.error}</div>}
                      </div>
                    ))}
                  </div>
                </div>
                <CopyBlock title="实时回归告警" content={runResult.adsMonitor.monitor.alerts.join("\n")} />
                <CopyBlock title="历史监控快照（PostgreSQL 持久化 History）" content={JSON.stringify(runResult.adsMonitor.monitor.history, null, 2)} />
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
