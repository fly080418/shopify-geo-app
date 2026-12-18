import { useState } from "react";
import { BlockStack, Button, Card, Select, Text } from "@shopify/polaris";
import type { recommendationShare } from "../services/recommendation-share";

type Groups = ReturnType<typeof recommendationShare>;

export function RecommendationShare({ groups, zh, busy, onReview }: {
  groups: Groups; zh: boolean; busy: boolean;
  onReview: (keyword: string, target: string, engine: string) => void;
}) {
  const [key, setKey] = useState("");
  const group = groups.find(g => g.key === key) ?? groups.find(g => g.total) ?? groups[0];
  const tracked = group?.rows[0];
  return <Card>
    <BlockStack gap="300">
      <Text as="h2" variant="headingMd">{zh ? "品牌推荐占比 · 近 7 天" : "Share of recommendations · Last 7 days"}</Text>
      {groups.length > 1 && <Select label={zh ? "追踪目标与引擎" : "Target and engine"}
        value={group.key} onChange={setKey}
        options={groups.map(g => ({ label: g.target + " · " + g.engine, value: g.key }))} />}
      {groups.length === 1 && <strong>{group.target} · {group.engine}</strong>}
      {!tracked ? <p>{zh ? "暂无完整的推荐名单。运行一次品牌推荐查询。旧记录、空回答及 Google 概览引用不计入占比。" :
        "No complete recommendation lists yet. Run a brand check. Older entries without brand lists, empty results and Google Overview citations are excluded."}</p> : <>
        <div className="rp-row">
          <strong>{zh ? "目标出现的问题数" : "Questions featuring your target"} · {tracked.count} / {group.answered}</strong>
          <span>{zh ? "品牌推荐总次数" : "Total brand recommendations"} · {group.total}</span>
        </div>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", minWidth: 410, textAlign: "left", borderSpacing: "0 9px" }}>
            <thead><tr>
              <th>{zh ? "目标和其他品牌" : "Target and other brands"}</th>
              <th>{zh ? "出现次数" : "Mentions"}</th>
              <th>{zh ? "占比" : "Share"}</th>
              <th>{zh ? "同题周变化" : "Matched change"}</th>
            </tr></thead>
            <tbody>{group.rows.map(row => <tr key={row.tracked ? "target" : "other:" + row.name}>
              <td style={{ maxWidth: 210, overflowWrap: "anywhere", fontWeight: row.tracked ? 700 : 400 }}>
                {row.name}{row.tracked ? (zh ? "（追踪目标）" : " (tracked)") : ""}
              </td>
              <td>{row.count}</td>
              <td style={{ minWidth: 80, paddingRight: 12 }}>{row.share.toFixed(1)}%
                <div style={{ background: "#e2e8f0", height: 5, borderRadius: 4 }}>
                  <div style={{ background: row.tracked ? "#047857" : "#64748b", height: 5, width: row.share + "%", borderRadius: 4 }} />
                </div>
              </td>
              <td>{row.delta === null ? "—" : (row.delta > 0 ? "+" : "") + row.delta.toFixed(1) + (zh ? " 个百分点" : " pp")}</td>
            </tr>)}</tbody>
          </table>
        </div>
        <Text as="p" variant="bodySm" tone="subdued">
          {zh ? "同题周变化只比较两周都检查过的问题，单位为百分点。可比问题数 " :
            "Change in percentage points uses only questions checked in both weeks. Matched questions · "}{group.matched}
        </Text>
        {group.gaps.length > 0 && <strong>{zh ? "追踪目标未出现的问题" : "Questions missing your target"}</strong>}
        {group.gaps.map(gap => <div className="rp-row" key={gap.keyword}>
          <div style={{ flex: 1, minWidth: 170, overflowWrap: "anywhere" }}>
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
