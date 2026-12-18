export type QuestionProduct = {
  title: string;
  productType?: string;
  vendor?: string;
  material?: string;
  size?: string;
  color?: string;
};

const clean = (text = "", max = 120) =>
  Array.from(text.normalize("NFKC").replace(/[\p{C}\s]+/gu, " ").trim()).slice(0, max).join("").trim();

export function buyerQuestions(product: QuestionProduct, scenario: string, zh: boolean, target: string) {
  const title = clean(product.title);
  if (!title) return [];
  const category = clean(product.productType, 65);
  const use = clean(scenario, 60);
  const context = use ? (zh ? "用于" + use + "时，" : " for " + use) : "";
  const ideas: { kind: string; query: string }[] = [];
  const normalized = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  const identifiers = [product.vendor, target].map(value => {
    const input = clean(value).toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0];
    return normalized(input.split(".")[0]);
  }).filter(Boolean);
  const discovery = zh ? context + "有哪些值得比较的" + category + "？"
    : "Which products in the " + category + " category should I compare" + context + "?";
  if (category && category.toLowerCase() !== title.toLowerCase() &&
      !identifiers.some(id => normalized(category + " " + use).includes(id))) {
    ideas.push({ kind: zh ? "品类发现" : "Category discovery", query: discovery });
  }
  ideas.push({ kind: zh ? "商品对比" : "Product comparison", query: zh
    ? context + title + " 和同类商品相比有哪些优缺点？"
    : "How does " + title + " compare with alternatives" + context + "?" });
  const spec = [product.material, product.size, product.color]
    .map(field => clean(field?.split(",")[0], 45)).find(Boolean);
  if (spec) ideas.push({ kind: zh ? "规格选择" : "Option selection", query: zh
    ? context + "选择 " + title + " 的「" + spec + "」规格前需要考虑什么？"
    : "What should I consider before choosing the " + spec + " option of " + title + context + "?" });
  ideas.push({ kind: zh ? "购买决策" : "Buying decision", query: zh
    ? (use ? title + " 适合" + use + "吗？有哪些限制？" : "购买 " + title + " 前应该核对哪些规格？")
    : (use ? "Is " + title + " suitable for " + use + ", and what are its limitations?"
      : "Which specifications should I check before buying " + title + "?") });
  return ideas;
}

export function productForQuestions(product: QuestionProduct) {
  const { title, productType, vendor, material, size, color } = product;
  return { title, productType, vendor, material, size, color };
}
