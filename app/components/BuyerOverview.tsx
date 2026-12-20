import { useState } from "react";
import { Link } from "@remix-run/react";
import { priceDifference } from "../services/visibility";

type Quote = {quote:string; actual:string; date:string; answer:string; links:string[]};
type Pair = {title:string; variant:string; country:string; provider:string; before:Quote; current:Quote};
type Alert = {id:string; productTitle:string; engine:string; verifiedValue:string; aiClaimedValue:string;
  variantLabel:string; country:string; recheckAt:string|null; productId:string};
type Props = {
  zh:boolean; metrics:number[][]; alerts:Alert[]; count:number; failed:boolean; paid:boolean;
  question?: {question:string; target:string; engine:string; answer:string; mentioned:boolean} | null;
  pairs:Pair[]; busy:boolean; error?:string; schedule:(id:string)=>void;
};

export function BuyerOverview({zh,metrics,alerts,count,failed,paid,question,pairs,busy,error,schedule}:Props) {
  const [step,choose] = useState(0);
  const t = (en:string,cn:string) => zh ? cn : en;
  const alert = alerts[0];
  const pair = pairs[0];
  const [mentions,total] = metrics[1];
  const rate = total ? Math.round(100*mentions/total) : null;
  const tabs = [
    [t("AI visibility","AI 可见度"), rate === null ? "—" : rate+"%",t("Natural mentions · 7 days","自然回答提及 · 近 7 天")],
    [t("Price Guard","价格监控"), failed ? "—" : String(count),t("Open price alerts","待核对报价")],
    [t("Rechecks","复测结果"), pair ? t("Matched","一致") : "—",t("Latest matched pair","最近一致的复测记录")],
  ];
  return <section className="buyer" aria-label={t("Buyer insights","买家洞察")}>
    <div className="buyer-head"><strong>{t("What shoppers see","买家看到的答案")}</strong>
      <Link to="/app/reports">{t("View reports","查看报告")} →</Link></div>
    <div className="buyer-tabs" role="group" aria-label={t("Inspect results","查看结果")}>
      {tabs.map(([name,value,label],i)=><button key={name} type="button" aria-pressed={step===i}
        onClick={()=>choose(i)} aria-controls="buyer-evidence">
        <span><em>0{i+1}</em>{name}</span><b>{value}</b><small>{label}</small>
      </button>)}
    </div>
    <div className="buyer-detail" id="buyer-evidence">
      {step === 0 && <>
        <div><small>{t("Latest buyer question · 7 days","最新买家问题 · 近 7 天")}</small>
          <h3>{question?.question || t("Would AI mention your store?","AI 会提到你的店铺吗？")}</h3>
          {question ? <><p>{question.engine} · {question.target} · {question.mentioned ? t("Mentioned","有提及") : t("No exact mention","未检测到准确提及")}</p>
            <details><summary>{t("Read the answer","查看原始回答")}</summary><p>{question.answer}</p></details></> :
            <p>{t("Ask a shopping question without naming your brand. Select Natural answer to track mentions.","输入不含品牌名的购物问题，选择自然回答来跟踪提及。")}</p>}
          <Link className="buyer-go" to="/app/citation#rank-check">{t("Test a question","检测买家问题")} →</Link>
        </div>
        <div className="buyer-bars">
          {[1,0,3].map((index,i)=>{
            const [n,d] = metrics[index];
            return <div key={index}><span>{[t("Natural mentions","自然回答提及"),t("Top 10 inclusion","进入前十候选"),t("Store citations in lists","榜单引用官网")][i]}
              <strong>{d ? n+" / "+d : "—"}</strong></span><i><b style={{width:(d ? 100*n/d : 0)+"%"}}/></i></div>;
          })}
          <small>{t("Each metric uses eligible checks only. Missing citation data is excluded.","分别按有效检测统计，缺失的引用证据不计入。")}</small>
        </div></>}
      {step === 1 && <>
        <div><small>{t("Latest open alert","最近待核对的提醒")}</small>
          <h3>{failed ? t("Alerts unavailable","提醒暂不可用") : alert?.productTitle || t("No open alerts","暂无待处理提醒")}</h3>
          {alert && <p>{[alert.variantLabel,alert.country,alert.engine].filter(Boolean).join(" · ")}</p>}
          <Link className="buyer-go" to="/app/price-guard#open-offers">{alert ? t("Review evidence","查看证据") : t("Check a price","检查报价")} →</Link>
        </div>
        {alert && <div><div className="buyer-values">
          <div><small>Shopify</small><b>{alert.verifiedValue}</b></div>
          <div><small>{t("AI quote","AI 报价")}</small><b>{alert.aiClaimedValue}</b></div>
        </div>
        <p>{t("Difference","差额")} · {priceDifference(alert.verifiedValue,alert.aiClaimedValue) ?? t("Verify currency","请核对币种")}</p>
        {alert.recheckAt ? <p role="status">{t("Next check after","下次复测不早于")} {alert.recheckAt.slice(0,16).replace("T"," ")} UTC</p> :
          paid && alert.productId && <button className="buyer-schedule" type="button" disabled={busy} onClick={()=>schedule(alert.id)}>
            {t("Schedule recheck after 24h","预约 24 小时后复测")}</button>}
        {error && <p role="alert">{error}</p>}</div>}
      </>}
      {step === 2 && <>
        <div><small>{t("Same variant, market and model","相同规格、市场和模型")}</small>
        <h3>{pair?.title || t("No matching recheck yet","暂无一致的复测记录")}</h3>
        <p>{pair ? [pair.variant,pair.country,pair.provider].join(" · ") :
          t("Compare a price alert with a later check for the same offer.","使用相同的商品条件再次检查错价。")}</p>
        <Link className="buyer-go" to="/app/price-guard">{t("Open Price Guard","打开价格监控")} →</Link></div>
        {pair && <div className="buyer-values">{[pair.before,pair.current].map((x,i)=><div key={i}>
          <small>{i ? t("Rechecked","复测") : t("First alert","上次异常")} · {x.date.slice(5,10)}</small>
          <b>{x.quote}</b><small>Shopify {x.actual}</small>
          <details><summary>{t("AI answer","查看原文")}</summary><p>{x.answer}</p>
          {x.links.filter(l=>/^https?:\/\//i.test(l)).map(l=><a href={l} key={l} target="_blank" rel="noreferrer">{l}</a>)}</details>
        </div>)}</div>}
      </>}
    </div>
  </section>;
}
