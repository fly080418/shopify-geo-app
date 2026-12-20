type Catalog = {
  title: string; description: string; vendor: string; productType: string; tags: string[];
  material?: string; size?: string; color?: string; hasGeoMetafield: boolean;
};
type Recommendation = { rank: number; brand: string; product: string; reason: string; domain: string };

const topics = [
  { id: "material", pattern: /\b(?:materials?|fabric|cotton|linen|wool|leather|polyester|wood(?:en)?|oak|steel|silicone|alumini?um)\b|材质|面料|纯棉|实木|不锈钢/i,
    label: ["Material", "材质"], action: ["Check the composition label. Add verified materials and care instructions.", "核对成分标签，补充真实材质和保养说明。"] },
  { id: "size", pattern: /\b(?:sizes?|sizing|dimensions?|width|height|length|measurements?|fit|inches)\b|\d\s*(?:cm|mm|inch)\b|尺寸|大小|尺码|厘米/i,
    label: ["Size and fit", "尺寸与适配"], action: ["Add measured dimensions with units or a size guide for each variant.", "补充各规格的实测尺寸与单位，或添加尺码表。"] },
  { id: "color", pattern: /\b(?:colou?rs?|shades?|finishes)\b|颜色|色号|配色/i,
    label: ["Colors and finishes", "颜色与表面处理"], action: ["Verify available options against the product photos and list their names.", "对照商品图片，核实并列出可选颜色或表面处理。"] },
  { id: "weight", pattern: /\b(?:weight|lightweight|heavy|pounds?|ounces?)\b|\d\s*(?:kg|lbs?|oz)\b|重量|轻量|千克/i,
    label: ["Weight", "重量"], action: ["Check the item weight and units separately from its packaged shipping weight.", "核对商品净重和单位，区分含包装的运输重量。"] },
  { id: "compatibility", pattern: /\b(?:compatib\w*|works with|supported models?|incompatible)\b|兼容|适用型号/i,
    label: ["Compatibility", "兼容性"], action: ["List tested models and known exclusions only.", "只列出已经测试的型号和明确的限制。"] },
  { id: "warranty", pattern: /\b(?:warrant(?:y|ies)|guarantee)\b|保修|质保/i,
    label: ["Warranty", "保修"], action: ["Check the applicable policy before stating coverage or duration.", "先核实适用政策，再注明保障范围或期限。"] },
] as const;

export function catalogSignals(product: Catalog) {
  const text = [product.title, product.description, ...product.tags].join(" ");
  const mentions = topics.filter(t => t.pattern.test(text)).map(t => t.id);
  const options = topics.filter(t => (t.id === "size" || t.id === "color" || t.id === "material")
    && product[t.id]?.trim()).map(t => t.id);
  return {
    title: product.title, mentions, options, hasSchema: product.hasGeoMetafield,
    noVendor: !product.vendor.trim(), noCategory: !product.productType.trim(),
    noDescription: !product.description.trim(),
  };
}

export function compareSignals(signals: ReturnType<typeof catalogSignals>, query: string,
  others: Recommendation[], zh: boolean) {
  const lang = zh ? 1 : 0;
  return topics.flatMap(topic => {
    const requested = topic.pattern.test(query);
    const sources = others.slice(0, 3).filter(item => topic.pattern.test(item.product + " " + item.reason))
      .map(item => "#" + item.rank + " " + item.brand);
    if (!requested && !sources.length) return [];
    const option = signals.options.includes(topic.id);
    const mentioned = signals.mentions.includes(topic.id);
    return [{
      id: topic.id, label: topic.label[lang], requested, sources, option, mentioned,
      action: topic.action[lang],
    }];
  }).sort((a, b) => Number(a.option || a.mentioned) - Number(b.option || b.mentioned) ||
    Number(b.requested) - Number(a.requested) || b.sources.length - a.sources.length);
}

// The query supplies topic names only. Never pass competitors' claims or generated advice as product facts.
export function rankWritingFocus(query: string) {
  const labels = topics.filter(t => t.pattern.test(query)).map(t => t.label[0]);
  return "Use only the supplied Shopify product facts. Omit unsupported features and policies." +
    (labels.length ? " Address these topics only where documented: " + labels.join(", ") + "." : "");
}
