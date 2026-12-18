import { useState } from "react";
import { useFetcher } from "@remix-run/react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { BlockStack, Button, Card, InlineStack, Select, Text, TextField } from "@shopify/polaris";
import type { loader } from "../routes/app.buyer-questions";
import { buyerQuestions } from "../services/buyer-questions";

type Product = { productId: string; title: string };

export function BuyerQuestions({ products, zh, busy, target, onLoad }: {
  products: Product[]; zh: boolean; busy: boolean; target: string; onLoad: (query: string) => void;
}) {
  const bridge = useAppBridge();
  const fetcher = useFetcher<typeof loader>();
  const [picked, setPicked] = useState<Product | null>(null);
  const [scenario, setScenario] = useState("");
  const [language, setLanguage] = useState("en");
  const [pickerError, setPickerError] = useState(false);
  const selected = picked ?? products[0];
  const pending = fetcher.state !== "idle";
  const current = selected && fetcher.data?.productId === selected.productId ? fetcher.data : null;
  const product = current?.product ?? selected;
  const ideas = product ? buyerQuestions(product, scenario, language === "zh", target) : [];
  const choices = picked && !products.some(p => p.productId === picked.productId) ? [picked, ...products] : products;
  function choose(item: Product) {
    if (item.productId !== selected?.productId) setScenario("");
    setPicked(item);
    fetcher.load("/app/buyer-questions?" + new URLSearchParams({ productId: item.productId }));
  }
  async function browse() {
    setPickerError(false);
    try {
      const rows = await bridge.resourcePicker({ type: "product", multiple: false, filter: { variants: false } });
      const first = rows?.[0];
      if (first) choose({ productId: first.id, title: first.title });
    } catch { setPickerError(true); }
  }
  return (
    <Card>
      <BlockStack gap="300">
        <Text as="h2" variant="headingMd">{zh ? "买家可能会怎么问？" : "What might shoppers ask?"}</Text>
        <Text as="p" variant="bodySm" tone="subdued">
          {zh ? "以下是根据商品资料生成的问法，不代表实际搜索量。填入问题免费，运行检查消耗 1 次查询。" :
            "These prompts use product details. Search volume is unknown. Loading a question is free. Running a check uses one query."}
        </Text>
        <InlineStack gap="300" blockAlign="end" wrap>
          {selected && <div style={{ flex: 1, minWidth: 180 }}>
            <Select label={zh ? "参考商品" : "Reference product"} value={selected.productId}
              disabled={pending || busy} options={choices.map(p => ({ value: p.productId, label: p.title }))}
              onChange={id => { const item = choices.find(p => p.productId === id); if (item) choose(item); }} />
          </div>}
          <Button onClick={browse} disabled={pending || busy}>{zh ? "浏览全部商品" : "Browse all products"}</Button>
          {selected && !current?.product && <Button disabled={busy} loading={pending}
            onClick={() => choose(selected)}>{zh ? "读取品类和规格" : "Load category and options"}</Button>}
        </InlineStack>
        {pickerError && <p role="alert">{zh ? "请在 Shopify 后台选择商品。" : "Open the product picker in Shopify Admin."}</p>}
        {current && !current.product && !pending && <p role="alert">{zh ? "未能读取最新资料，当前只使用商品标题。" : "Could not refresh details. Suggestions use the title only."}</p>}
        {selected && <InlineStack gap="300" blockAlign="end" wrap>
          <div style={{ flex: 1, minWidth: 180 }}>
            <TextField label={zh ? "使用场景（选填）" : "Use case (optional)"} autoComplete="off" value={scenario}
              maxLength={60} onChange={setScenario} placeholder={language === "zh" ? "例如：小户型" : "e.g. small apartments"} />
          </div>
          <Select label={zh ? "提问语言" : "Question language"} value={language} onChange={setLanguage}
            options={[{ label: "English", value: "en" }, { label: "中文", value: "zh" }]} />
        </InlineStack>}
        {!pending && ideas.map(idea => (
          <div key={idea.kind} className="rp-row" style={{ borderTop: "1px solid #ddd", paddingTop: 10 }}>
            <div style={{ flex: 1, minWidth: 180, overflowWrap: "anywhere" }}>
              <Text as="p" variant="bodySm" tone="subdued">{idea.kind}</Text>
              <p>{idea.query}</p>
            </div>
            <Button disabled={busy} onClick={() => onLoad(idea.query)}>{zh ? "填入并编辑" : "Use and edit"}</Button>
          </div>
        ))}
      </BlockStack>
    </Card>
  );
}
