import { useState } from "react";
import { useFetcher } from "@remix-run/react";
import { useAppBridge } from "@shopify/app-bridge-react";
import type { action } from "../routes/app.ai-orders";

export function OrderAttribution({ zh }: { zh: boolean }) {
  const bridge = useAppBridge();
  const report = useFetcher<typeof action>();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const busy = asking || report.state !== "idle";
  async function refresh() {
    setAsking(true);
    setError("");
    try {
      const access = await bridge.scopes.query();
      if (!access.granted.includes("read_orders") && !access.granted.includes("write_orders")) {
        const consent = await bridge.scopes.request(["read_orders"]);
        if (!consent.detail.granted.includes("read_orders")) {
          setError(
            zh
              ? "未授予订单权限，其他功能仍可使用。"
              : "No order access granted. Other features remain available."
          );
          return;
        }
      }
      report.submit({}, { method: "post", action: "/app/ai-orders" });
    } catch {
      setError(
        zh
          ? "无法请求订单权限，请在 Shopify 后台检查应用授权。"
          : "Unable to request order access. Check the app permissions in Shopify."
      );
    } finally {
      setAsking(false);
    }
  }
  const data = report.data;
  return (
    <section className="rp-panel" style={{ marginBottom: 16 }}>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 12,
        }}
      >
        <h2 style={{ fontSize: 16, fontWeight: 650, margin: 0 }}>
          {zh ? "AI 来源订单 · 近 30 天" : "AI-tagged orders · Last 30 days"}
        </h2>
        <button type="button" className="rp-btn-secondary rp-btn-sm" disabled={busy} onClick={refresh}>
          {busy ? (zh ? "读取中…" : "Loading…") : zh ? "查看订单汇总" : "View order summary"}
        </button>
      </div>
      <p style={{ fontSize: 13, color: "#475569", margin: "8px 0" }}>
        {zh
          ? "需授权只读订单权限。按购物车 AI 来源标记统计净收款，排除测试、取消、零收款和全额退款订单。标记不代表 AI 直接促成交易。"
          : "Requires optional order access. Uses cart source tags and net payments. Excludes test, canceled, unpaid and fully refunded orders. Tags do not prove a sale was caused by AI."}
      </p>
      <div aria-live="polite">
        {error ||
          (!busy &&
            data &&
            ("unavailable" in data ? (
              zh ? (
                "无法读取订单，请核对 Shopify 订单权限后重试。"
              ) : (
                "Orders unavailable. Check Shopify order permissions and retry."
              )
            ) : (
              <>
                <p style={{ fontWeight: 600, color: data.partial ? "#92400e" : "#475569" }}>
                  {data.partial
                    ? zh
                      ? "仅统计最近 500 笔，非全量"
                      : "Partial report · Newest 500 orders only"
                    : (zh ? "已检查订单数 " : "Orders checked · ") + data.scanned}
                </p>
                {data.rows.length === 0 ? (
                  <div>
                    <p>
                      {zh ? "检查范围内没有符合条件的标记订单。" : "No eligible tagged orders in this sample."}
                    </p>
                    {data.scanned > 0 && (
                      <p style={{ fontSize: 12, color: "#92400e", marginTop: 4 }}>
                        {zh
                          ? "⚠️ 归因落差排查：若 Shopify 原生 Order Conversion Summary 显示已有 AI 转化但此处为 0，请检查主题 App Embed 与 Cookie Consent 弹窗是否拦截了归因脚本。"
                          : "⚠️ Attribution gap check: If Shopify's Order Conversion Summary shows AI traffic/orders while this is 0, check whether your Theme App Embed or Cookie Consent banner is blocking attribution."}
                      </p>
                    )}
                  </div>
                ) : (
                  <table style={{ width: "100%", textAlign: "left", marginTop: 10 }}>
                    <thead>
                      <tr>
                        <th>{zh ? "来源" : "Source"}</th>
                        <th>{zh ? "订单" : "Orders"}</th>
                        <th>{zh ? "净收款" : "Net payments"}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.rows.map((row) => (
                        <tr key={row.source + row.currency}>
                          <td>{row.source}</td>
                          <td>{row.orders}</td>
                          <td>
                            {row.net} {row.currency}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </>
            )))}
      </div>
    </section>
  );
}
