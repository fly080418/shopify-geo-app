import { useFetcher } from "@remix-run/react";
import { useState } from "react";
import { Button, InlineStack, Select, Text } from "@shopify/polaris";
import type { loader } from "../routes/app.audit-offers";

const countries = [
  ["US", "United States", "美国"], ["CA", "Canada", "加拿大"], ["GB", "United Kingdom", "英国"],
  ["AU", "Australia", "澳大利亚"], ["DE", "Germany", "德国"], ["FR", "France", "法国"],
  ["ES", "Spain", "西班牙"], ["IT", "Italy", "意大利"], ["JP", "Japan", "日本"], ["CN", "China", "中国"],
];

export function OfferCheck({ productId, zh, busy, onWatch, onAudit }: {
  onWatch?: (variant: string, country: string) => void;
  productId: string; zh: boolean; busy: boolean; onAudit: (variant: string, country: string) => void;
}) {
  const fetcher = useFetcher<typeof loader>();
  const [country, setCountry] = useState("");
  const [selection, setSelection] = useState("");
  const [pages, setPages] = useState<string[]>([""]);
  const pending = fetcher.state !== "idle";
  const current = fetcher.data?.productId === productId && fetcher.data.country === country ? fetcher.data : null;
  const page = current && "offers" in current ? current : null;
  const offer = page?.offers.find(item => item.variantId === selection);
  function load(code: string, stack: string[]) {
    setCountry(code);
    setSelection("");
    setPages(stack);
    const query = new URLSearchParams({ productId, country: code });
    if (stack.length > 1) query.set("after", stack[stack.length - 1]);
    fetcher.load("/app/audit-offers?" + query);
  }

  return (
    <details style={{ borderTop: "1px solid #e3e5e7", paddingTop: 12 }}
      onToggle={event => { if (event.currentTarget.open && !current && !pending) load(country, pages); }}>
      <summary style={{ cursor: "pointer", fontWeight: 600 }}>
        {zh ? "按规格和国家核查报价" : "Check a specific variant and country"}
      </summary>
      <div style={{ display: "grid", gap: 12, marginTop: 12 }}>
        <InlineStack gap="300" blockAlign="end">
          <div style={{ minWidth: 180 }}>
            <Select label={zh ? "目标国家" : "Destination"} value={country} disabled={pending || busy}
              options={[{ value: "", label: zh ? "店铺默认" : "Shop default" },
                ...countries.map(([value, en, cn]) => ({ value, label: zh ? cn : en }))]}
              onChange={value => load(value, [""])} />
          </div>
          <div style={{ minWidth: 180, flex: 1 }}>
            <Select label={zh ? "规格 / SKU" : "Variant / SKU"} value={selection} disabled={!page || pending || busy}
              options={[{ value: "", label: pending ? (zh ? "读取中…" : "Loading…") : (zh ? "选择规格" : "Choose a variant") },
                ...(page?.offers ?? []).map(item => ({ value: item.variantId, label: item.variantLabel + " · " + item.price + " " + item.currencyCode }))]}
              onChange={setSelection} />
          </div>
          <Button variant="primary" disabled={!offer || busy || pending} onClick={() => offer && onAudit(offer.variantId, country)}>
            {zh ? "核查此规格 · 1 次查询" : "Audit variant · 1 query"}
          </Button>
          {onWatch && <Button disabled={!offer || busy || pending} onClick={() => offer && onWatch(offer.variantId, country)}>
            {zh ? "监控此规格" : "Watch variant"}
          </Button>}
        </InlineStack>
        <InlineStack gap="200">
          {pages.length > 1 && <Button disabled={pending} onClick={() => load(country, pages.slice(0, -1))}>{zh ? "上一页" : "Previous"}</Button>}
          {page?.next && <Button disabled={pending} onClick={() => load(country, [...pages, page.next!])}>{zh ? "下一页" : "Next"}</Button>}
          {current && "error" in current && <Button onClick={() => load(country, [""])}>{zh ? "读取失败，重试" : "Price lookup failed. Retry"}</Button>}
        </InlineStack>
        {offer && <Text as="p" variant="bodyMd" fontWeight="semibold">
          Shopify · {offer.price} {offer.currencyCode}
          {offer.compareAtPrice && <> · {zh ? "划线价" : "Compare at"} <s>{offer.compareAtPrice} {offer.currencyCode}</s></>}
        </Text>}
        <Text as="p" variant="bodySm" tone="subdued">
          {zh ? "预览不消耗额度。价格以 Shopify 返回为准，未启用的市场可能使用默认价格。引用链接需能确认规格和所选国家。" :
            "Preview is free. Shopify may return default pricing for inactive markets. Citations must identify the variant and any selected country."}
        </Text>
      </div>
    </details>
  );
}

const reasons: Record<string, [string, string]> = {
  "third-party": ["Other seller or site", "第三方网站"],
  "other-page": ["Different page", "非目标商品页"],
  "other-variant": ["Different variant", "其他规格"],
  "other-market": ["Different market", "其他市场"],
  "variant-unconfirmed": ["Variant missing", "缺少规格信息"],
  "market-unconfirmed": ["Country missing", "缺少国家信息"],
  matched: ["Matching product link", "商品链接匹配"],
  invalid: ["Invalid source", "来源无效"],
};

export function citationLabel(reason: string, zh: boolean) {
  return (reasons[reason] ?? reasons.invalid)[zh ? 1 : 0];
}
