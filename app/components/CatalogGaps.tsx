import { BlockStack, Button, Text } from "@shopify/polaris";
import { observedPosition } from "../services/rank-insights";
import { compareSignals, type catalogSignals } from "../services/catalog-gaps";

type Props = {
  signals: ReturnType<typeof catalogSignals>;
  query: string; target: string; engine: string; zh: boolean;
  items: Parameters<typeof compareSignals>[2]; editUrl: string; retry: () => void;
};

export function CatalogGaps({ signals, query, target, engine, items, zh, editUrl, retry }: Props) {
  const others = engine === "google_aio" ? [] : items.filter(item =>
    observedPosition(target, [item]) === null && item.brand.trim() && item.brand.toLowerCase() !== "unknown");
  const rows = compareSignals(signals, query, others, zh);
  const missing = [
    signals.noVendor && (zh ? "品牌" : "vendor"),
    signals.noCategory && (zh ? "商品类型" : "product type"),
    signals.noDescription && (zh ? "描述" : "description"),
  ].filter(Boolean);
  return <div style={{ background: "white", borderRadius: 10, padding: 14, overflowWrap: "anywhere" }}>
    <BlockStack gap="300">
      <Text as="h3" variant="headingMd">{zh ? "商品资料差距诊断" : "Product information gaps"}</Text>
      <strong>{signals.title}</strong>
      <p>{others.length
        ? (zh ? "对照买家问题和最多三个其他推荐结果。AI 推荐理由未经独立验证，不能作为你的商品事实。" :
          "Compared with the buyer question and up to three other recommendations. AI reasons are unverified and do not establish facts about your product.")
        : (zh ? "没有可比较的品牌推荐，仅核对买家问题与商品资料。" :
          "No comparable brand recommendations. Checking the buyer question against your catalog only.")}</p>
      {!!missing.length && <p>{zh ? "Shopify 空字段 · " : "Empty Shopify fields · "}{missing.join(", ")}</p>}
      <p>{zh ? "结构化数据字段" : "Schema metafield"} · {signals.hasSchema ? (zh ? "已有" : "Present") : (zh ? "缺少" : "Missing")}</p>
      {rows.map(row => <div key={row.id} style={{ borderTop: "1px solid #ddd", paddingTop: 8 }}>
        <strong>{row.label} · {row.option ? (zh ? "已有规格选项" : "Option present") :
          row.mentioned ? (zh ? "商品资料有提及" : "Mentioned in catalog") :
            (zh ? "未检测到相关信息" : "No matching terms detected")}</strong>
        <p>{[...(row.requested ? [zh ? "买家问题" : "Buyer question"] : []), ...row.sources].join(" · ")}</p>
        {!row.option && !row.mentioned && <p>{row.action}</p>}
      </div>)}
      {!rows.length && <p>{zh ? "未识别出可对照的规格主题，请查看上方推荐原文。" : "No comparable specification topics detected. Review the results above."}</p>}
      <Text as="p" variant="bodySm" tone="subdued">{zh ?
        "按标题、描述、标签和规格关键词匹配，可能遗漏。先核对商品并保存，再刷新诊断。更新 JSON-LD 不会补填 Shopify 原始字段。" :
        "Keyword matches in titles, descriptions, tags and options can miss details. Save product edits and refresh. A JSON-LD update will not fill Shopify fields."}</Text>
      <div className="rp-row">
        <Button url={editUrl} target="_blank">{zh ? "编辑 Shopify 商品" : "Edit product in Shopify"}</Button>
        <Button onClick={retry}>{zh ? "刷新诊断（免费）" : "Refresh check (free)"}</Button>
      </div>
    </BlockStack>
  </div>;
}
