import { json, type LoaderFunctionArgs } from "@remix-run/node";
import { Link, useFetcher, useLoaderData } from "@remix-run/react";
import { useEffect, useState } from "react";
import prisma from "../db.server";
import { authenticate, getMonthlyShopSettings, RANK_HISTORY_LIMITS } from "../shopify.server";
import { priceImpact, weeklyActivity } from "../services/visibility";
import { rankSeries } from "../services/dashboard";

export async function loader({ request }: LoaderFunctionArgs) {
  const { session: { shop } } = await authenticate.admin(request);
  const settings = await getMonthlyShopSettings(shop);
  const now = new Date();
  const createdAt = { gt: new Date(+now - 28 * 86400000), lte: now };
  const [checks, incidents, open, samples, prices, closed, totalChecks] = await Promise.all([
    prisma.rankHistory.findMany({ where: { shop, createdAt }, take: RANK_HISTORY_LIMITS[settings.plan] ?? 3,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: { keyword: true, brandOrDomain: true, engine: true, rank: true, createdAt: true, storeCited: true } }),
    prisma.hallucinationAlert.findMany({ where: { shop, createdAt }, select: { createdAt: true } }),
    prisma.hallucinationAlert.count({ where: { shop, fixed: false } }),
    prisma.rankHistory.findMany({ where: { shop, createdAt, evidence: { not: null } }, select: { storeCited: true, createdAt: true } }),
    prisma.priceObservation.findMany({ where: { shop, createdAt }, select: { engine: true, status: true, createdAt: true } }),
    prisma.hallucinationAlert.count({ where: { shop, fixed: true, resolvedAt: createdAt } }),
    prisma.rankHistory.count({ where: { shop, createdAt } }),
  ]);
  return json({ totalChecks, unknown: samples.filter(r => r.storeCited === null).length, weekly: weeklyActivity(samples, incidents, now), open, checks: samples.length, closed, impact: priceImpact(prices, now),
    incidents: incidents.length, series: rankSeries(checks), digest: settings.digestNextAt });
}

export default function Reports() {
  const data = useLoaderData<typeof loader>();
  const [zh, language] = useState(false);
  useEffect(() => language(localStorage.getItem("rp_ui_locale") === "zh"), []);
  const [key, select] = useState("");
  const current = data.series.find(row => row.key === key) ?? data.series[0];
  const digest = useFetcher<{ ok: boolean }>();
  const max = Math.max(1, ...data.weekly.map(w => w.alerts));
  return <main className="rp-shell">
    <Link to="/app">{zh ? "← 返回总览" : "← Overview"}</Link>
    <section className="rp-report-head">
      <h1>{zh ? "报告中心" : "Reports"}</h1>
      <p>{zh ? "过去 28 天 · 按 UTC 每 7 天分组 · 仅排名明细受套餐条数限制" :
        "Last 28 days · Rolling 7-day windows in UTC · Plan history limits apply to position details only"}</p>
      <div className="rp-statline">
        <span>{zh ? "排名检测" : "Rank checks"} <b>{data.totalChecks}</b></span>
        <span>{zh ? "新增错价提醒" : "New price alerts"} <b>{data.incidents}</b></span>
        <span>{zh ? "全部待处理" : "All open alerts"} <b>{data.open}</b></span>
      </div>
    </section>
    <section className="rp-panel">
      <h2 className="rp-heading">{zh ? "复测效果 · 报价一致率" : "Impact · Price match rate"}</h2>
      <p>{zh ? "近 28 天复查通过并关闭的告警" : "Alerts verified and closed in 28 days"} <b>{data.closed}</b></p>
      <div className="rp-analytics-grid">
        {data.impact.map((p,i) => <div key={i} className="rp-impact">
          <span>{i ? (zh ? "最近 14 天" : "Last 14 days") : (zh ? "此前 14 天" : "Previous 14 days")}</span>
          <strong>{p.percent === null ? "—" : p.percent + "%"}</strong>
          <span>{p.matches}/{p.total} {zh ? "报价一致 · 未确认" : "matched · inconclusive"} {p.unknown}</span>
          <small>{p.engines.join(" · ") || (zh ? "尚无记录" : "No observations")}</small>
        </div>)}
      </div>
      <p className="rp-hint">{zh ? "按检测次数统计，排除未确认报价。两期商品和引擎可能不同，不代表修复带来的因果变化。" :
        "Counts checks with comparable quotes. Products and engines can differ across periods. Changes cannot be attributed to edits alone."}</p>
      <Link to="/app/price-guard">{zh ? "核对商品报价 →" : "Check a product price →"}</Link>
    </section>
    <div className="rp-analytics-grid">
      {(["rate", "alerts"] as const).map(metric => <section key={metric} className="rp-panel">
        <h2 className="rp-heading">{metric === "rate" ? (zh ? "店铺域名引用率" : "Store citation rate") :
          (zh ? "新增价格与币种异常" : "New price and currency alerts")}</h2>
        <p className="rp-hint">{metric === "rate" ? (zh ? "引用店铺域名的回答 / 有记录的回答。仅统计新版检测，排除证据不足的记录。" :
          "Answers citing your store domain / measured answers. Only checks with the new evidence format and usable sources count.") :
          (zh ? "按首次发现时间统计，重复告警不累加。" : "Grouped by first detection. Repeat checks of an open alert count once.")}</p>
        {metric === "rate" && <p className="rp-hint">{zh ? "证据不足" : "Unverified"} · {data.unknown} / {data.checks}</p>}
        {data.weekly.map(w => <div key={w.start} className="rp-chart-row">
          <span>{w.start}</span>
          <div><i style={{ width: (metric === "rate" ? w.rate ?? 0 : 100 * w.alerts / max) + "%",
            background: metric === "rate" ? "#6554cb" : "#db7854" }}/></div>
          <b>{metric === "rate" ? w.rate === null ? "—" : w.rate + "% (" + w.hits + "/" + w.total + ")" : w.alerts}</b>
        </div>)}
        <Link to={metric === "rate" ? "/app/citation" : "/app/price-guard"}>
          {metric === "rate" ? (zh ? "检查排名 →" : "Check ranking →") : (zh ? "查看报价 →" : "Open Price Guard →")}
        </Link>
      </section>)}
    </div>
    <section className="rp-panel">
      <h2 className="rp-heading">{zh ? "排名趋势" : "Position trend"}</h2>
      {current ? <>
        <select className="rp-search-input" aria-label={zh ? "搜索条件" : "Tracked query"} value={current.key} onChange={e => select(e.target.value)}>
          {data.series.map(row => <option key={row.key} value={row.key}>{row.checks[0].keyword} · {row.checks[0].brandOrDomain} · {row.checks[0].engine}</option>)}
        </select>
        <p className="rp-hint">{zh ? "最近最多 12 次 · 越高越靠前 · — 表示未确认" : "Last 12 checks at most · Higher is better · — means unconfirmed"}</p>
        <div className="rp-position-bars">{[...current.checks].reverse().map((c, i) => <div key={i}>
          <b>{c.rank ? "#" + c.rank : "—"}</b><i style={{ height: c.rank ? Math.max(8, 110 - (c.rank - 1) * 10) : 2 }}/>
          <small>{c.createdAt.slice(5, 10)}</small>
        </div>)}</div>
      </> : <Link to="/app/citation">{zh ? "先运行一次排名检测 →" : "Run a first ranking check →"}</Link>}
    </section>
    <digest.Form className="rp-panel rp-row" action="/app/digest" method="post">
      <div><h2 className="rp-heading">{zh ? "每周报告" : "Weekly email"}</h2>
        <p>{data.digest ? (zh ? "下次发送 " : "Next delivery ") + data.digest.slice(0, 10) + " UTC" :
          (zh ? "向 Shopify 店铺邮箱发送排名和价格提醒摘要。" : "Send ranking and price summaries to your Shopify store email.")}</p></div>
      <button className="rp-btn-primary" disabled={digest.state !== "idle"} name="mode" value={data.digest ? "off" : "on"}>
        {data.digest ? (zh ? "取消订阅" : "Unsubscribe") : (zh ? "开启周报" : "Enable weekly email")}
      </button>
      {digest.data?.ok === false && <p role="alert">{zh ? "请检查店铺邮箱后重试。" : "Check the store email and retry."}</p>}
    </digest.Form>
  </main>;
}
