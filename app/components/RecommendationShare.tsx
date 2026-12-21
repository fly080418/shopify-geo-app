import { useState } from "react";
import { BlockStack, Button, Card, Select, Text } from "@shopify/polaris";
import type { recommendationShare } from "../services/recommendation-share";

type Groups = ReturnType<typeof recommendationShare>;

export function RecommendationShare({ groups, zh, busy, onReview }: {
  groups: Groups; zh: boolean; busy: boolean;
  onReview: (keyword: string, target: string, engine: string) => void;
}) {
  const [key, setKey] = useState("");
  const [selection, setSelection] = useState<boolean | null>(null);
  const pairs = [...new Map(groups.map(g => [JSON.stringify([g.target, g.engine]), g])).entries()];
  const pair = pairs.find(([id]) => id === key) ?? pairs[0];
  const samples = groups.filter(g => g.target === pair?.[1].target && g.engine === pair?.[1].engine);
  const named = selection ?? (!samples.some(g => !g.named && g.answered) && samples.some(g => g.named && g.answered));
  const group = samples.find(g => g.named === named);
  const tracked = group?.rows[0];
  return <Card>
    <BlockStack gap="300">
      <Text as="h2" variant="headingMd">{zh ? "买家不点名时，你会被推荐吗？" : "Do buyers find you without naming you?"}</Text>
      {pairs.length > 1 && <Select label={zh ? "追踪目标与引擎" : "Target and engine"}
        value={pair[0]} onChange={id => { setKey(id); setSelection(null); }}
        options={pairs.map(([value,g]) => ({ label: g.target + " · " + g.engine, value }))} />}
      <div className="rp-discovery">
        <div className="rp-discovery-head">
          <strong>{pair ? pair[1].target + " · " + ({ chatgpt: "ChatGPT", perplexity: "Perplexity", gemini: "Gemini", claude: "Claude" }[pair[1].engine] ?? pair[1].engine) : (zh ? "等待首次检测" : "Awaiting first check")}</strong>
          <span>{zh ? "近 7 天 · 入选问题比例" : "Last 7 days · Inclusion rate"}</span>
        </div>
        {!pair && <Text as="p" tone="subdued" variant="bodySm">{zh ? "当前暂无近 7 天检测数据。前往 AI Visibility 运行一次买家问题查询后，这里将自动统计未点名推荐比例。" : "No check data in the last 7 days. Run a buyer question in AI Visibility to see your unprompted recommendation share."}</Text>}
        <div className="rp-split" role="group" aria-label={zh ? "按提问方式查看" : "Question type"}>
          {[false,true].map(mode => {
            const sample = samples.find(g => g.named === mode);
            const total = sample?.answered ?? 0;
            const hits = sample?.rows[0]?.count ?? 0;
            const percent = total ? Math.round(hits * 100 / total) : null;
            return <button key={String(mode)} type="button" aria-pressed={named === mode} onClick={() => setSelection(mode)}>
              <span>{mode ? (zh ? "点名提问" : "Named questions") : (zh ? "未点名提问" : "Unprompted discovery")}</span>
              <strong>{percent === null ? "—" : percent + "%"}</strong>
              <small>{total ? hits + " / " + total + (zh ? " 个问题入选" : " questions") : (zh ? "暂无有效样本" : "No usable samples")}</small>
              <i><i style={{ width: (percent ?? 0) + "%" }}/></i>
            </button>;
          })}
        </div>
        <p>{zh ? "按问题是否含目标名或域名首段分组，别名可能漏识别。只统计套餐内可见的完整推荐名单，每题取最新一次。" :
          "Grouped by the tracked name or first domain label in the question. Aliases can be missed. Only the latest response per question in your plan history counts. Incomplete lists are excluded."}</p>
      </div>
      <Text as="h3" variant="headingSm">{named ? (zh ? "点名提问" : "Named questions") : (zh ? "未点名提问" : "Unprompted discovery")} · {zh ? "品牌推荐占比" : "Share of recommendations"}</Text>
      {!group || !tracked ? <p>{zh ? "暂无完整的推荐名单。运行一次品牌推荐查询。旧记录、空回答及 Google 概览引用不计入占比。" :
        "No complete recommendation lists yet. Run a brand check. Older entries without brand lists, empty results and Google Overview citations are excluded."}</p> : <>
        <p>{zh ? "上方看有多少问题推荐你，下方看你在全部 " + group.total + " 次品牌推荐中占多少。" :
          "The cards count questions that included you. These bars divide all " + group.total + " recommendations by brand."}</p>
        <div className="rp-share-rows">
          {group.rows.map(row => <div key={row.tracked ? "target" : "other:" + row.name} data-tracked={row.tracked}>
            <div>
              <strong>{row.name}{row.tracked ? (zh ? " · 追踪目标" : " · Tracked") : ""}</strong>
              <b>{row.share.toFixed(1)}%</b>
            </div>
            <div className="rp-share-track"><i style={{ width: row.share + "%" }} /></div>
            <div><small>{zh ? "入选 " + row.count + " 次" : "Included " + row.count + (row.count === 1 ? " time" : " times")}</small>
              <small>{zh ? "同题周变化 " : "Weekly change "}{row.delta === null ? "—" : (row.delta > 0 ? "+" : "") + row.delta.toFixed(1) + (zh ? " 个百分点" : " pp")}</small>
            </div>
          </div>)}
        </div>
        <Text as="p" variant="bodySm" tone="subdued">
          {zh ? "同题周变化只比较两周都检查过的问题，单位为百分点。可比问题数 " :
            "Change in percentage points uses only questions checked in both weeks. Matched questions · "}{group.matched}
        </Text>
        {group.gaps.length > 0 && <strong>{zh ? "建议复查 · 最近未入选的问题" : "Review next · Latest missed questions"}</strong>}
        {group.gaps.map(gap => <div className="rp-row" key={gap.keyword}>
          <div style={{ flex: "1 1 180px", minWidth: 0, overflowWrap: "anywhere" }}>
            <p>{gap.keyword}</p><small>{zh ? "首位结果" : "First result"} · {gap.first}</small>
          </div>
          <Button disabled={busy} onClick={() => onReview(gap.keyword, group.target, group.engine)}>
            {zh ? "填入复查条件" : "Load for review"}
          </Button>
        </div>)}
      </>}
      {!!group?.excluded && <p>{zh ? "本周缺少完整名单，未计入的问题数" : "Questions excluded for incomplete lists this week"} · {group.excluded}</p>}
      <details>
        <summary>{zh ? "如何计算？" : "How is this calculated?"}</summary>
        <p>{zh ? "按套餐可见历史，每个问题每周只取最新回答。同一品牌在一次回答中只计一次。目标按完整品牌名或域名匹配，商品名提及不计。占比为该品牌出现次数除以全部品牌出现次数。最多展示五个其他品牌。此数据不代表市场份额或搜索量。" :
          "Within your plan’s history, only the latest answer per question per week counts. Brands count once per answer. The target must match the brand name or domain, not just a product title. Share divides mentions by all brand mentions. Up to five other brands are shown. This sample does not measure search volume or market share."}</p>
      </details>
    </BlockStack>
  </Card>;
}
