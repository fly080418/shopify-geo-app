export const freeTools = [
  { slug: "ai-price-checker", title: "AI Price Checker", mode: "price",
    detail: "Compare a public USD price with one live AI quote. Review the currency and sources before changing your listing." },
  { slug: "chatgpt-product-visibility", title: "ChatGPT Product Visibility Checker", mode: "chatgpt",
    detail: "Start with ChatGPT. Enter a buyer question to see which products are listed and whether your domain appears." },
  { slug: "shopify-ai-search-audit", title: "Shopify AI Search Audit", mode: "rank",
    detail: "Review store crawl readiness alongside a live shopping answer. Look for missing product information and competing brands." },
  { slug: "ai-brand-mention-checker", title: "AI Brand Mention Checker", mode: "mention",
    detail: "Count exact brand mentions in a saved AI answer. A mention alone does not establish a recommendation or rank." },
  { slug: "shopify-knowledge-base-checker", title: "Shopify Knowledge Base Checker", mode: "policy",
    detail: "Compare the return window on your policy page with a published fact from Sales channels → Agentic → Knowledge base." },
  { slug: "shopify-tax-threshold-checker", title: "Shopify Tax & VAT Threshold Checker", mode: "tax",
    detail: "Check US state economic nexus, UK VAT, and EU IOSS thresholds before enabling Shopify tax collection—prevent surprise checkout drop-offs." },
] as const;

export type TaxLang = "en" | "zh" | "ja" | "de" | "fr" | "es";

export const TAX_REGION_LABELS: Record<TaxLang, Record<string, string>> = {
  en: {
    "us-standard": "US Standard States ($100k or 200 orders)",
    "us-ca": "California ($500k sales)",
    "us-tx": "Texas ($500k sales)",
    "us-ny": "New York ($500k & 100 orders)",
    "us-fl": "Florida ($100k sales)",
    "uk-vat": "United Kingdom (UK VAT / £135 rule)",
    "eu-ioss": "European Union (EU IOSS / €150 rule)",
  },
  zh: {
    "us-standard": "美国标准州（$10万 或 200单/年）",
    "us-ca": "美国加州（$50万/年）",
    "us-tx": "美国德州（$50万/年）",
    "us-ny": "美国纽约州（$50万 且 100单/年）",
    "us-fl": "美国佛州（$10万/年）",
    "uk-vat": "英国（UK VAT / £135 小包规则）",
    "eu-ioss": "欧盟（EU IOSS / €150 规则）",
  },
  ja: {
    "us-standard": "米国標準州（$10万 または 200件/年）",
    "us-ca": "カリフォルニア州（$50万/年）",
    "us-tx": "テキサス州（$50万/年）",
    "us-ny": "ニューヨーク州（$50万 かつ 100件/年）",
    "us-fl": "フロリダ州（$10万/年）",
    "uk-vat": "イギリス（UK VAT / £135ルール）",
    "eu-ioss": "EU（IOSS / €150ルール）",
  },
  de: {
    "us-standard": "US-Standardstaaten ($100k oder 200 Best.)",
    "us-ca": "Kalifornien ($500k Umsatz)",
    "us-tx": "Texas ($500k Umsatz)",
    "us-ny": "New York ($500k & 100 Best.)",
    "us-fl": "Florida ($100k Umsatz)",
    "uk-vat": "Großbritannien (UK VAT / £135-Regel)",
    "eu-ioss": "EU (IOSS / €150-Regel)",
  },
  fr: {
    "us-standard": "États US standard (100 k$ ou 200 cmd)",
    "us-ca": "Californie (500 k$ ventes)",
    "us-tx": "Texas (500 k$ ventes)",
    "us-ny": "New York (500 k$ & 100 cmd)",
    "us-fl": "Floride (100 k$ ventes)",
    "uk-vat": "Royaume-Uni (TVA UK / règle 135 £)",
    "eu-ioss": "Union européenne (IOSS / règle 150 €)",
  },
  es: {
    "us-standard": "Estados estándar EE. UU. ($100k o 200 ped.)",
    "us-ca": "California ($500k ventas)",
    "us-tx": "Texas ($500k ventas)",
    "us-ny": "Nueva York ($500k y 100 ped.)",
    "us-fl": "Florida ($100k ventas)",
    "uk-vat": "Reino Unido (VAT UK / regla £135)",
    "eu-ioss": "Unión Europea (IOSS / regla €150)",
  },
};

export function evaluateTaxThreshold(region: string, annualSales: number, annualOrders: number, lang: TaxLang = "en") {
  const checks: Record<string, () => boolean> = {
    "us-standard": () => annualSales >= 100000 || annualOrders >= 200,
    "us-ca": () => annualSales >= 500000,
    "us-tx": () => annualSales >= 500000,
    "us-ny": () => annualSales >= 500000 && annualOrders >= 100,
    "us-fl": () => annualSales >= 100000,
    "uk-vat": () => annualSales >= 90000,
    "eu-ioss": () => annualSales >= 10000,
  };
  const key = checks[region] ? region : "us-standard";
  const reached = checks[key]();
  const regionName = TAX_REGION_LABELS[lang]?.[key] ?? TAX_REGION_LABELS.en[key];
  const isCrossBorder = key === "uk-vat" || key === "eu-ioss";

  const copy: Record<TaxLang, { headlineOn: string; headlineOff: string; actionOn: string; actionOff: string; ddpOn: string; ddpOff: string; ddpCross: string }> = {
    en: {
      headlineOn: `Threshold Reached (${regionName}) — Tax registration & collection likely required.`,
      headlineOff: `Below Threshold (${regionName}) — No economic nexus yet.`,
      actionOn: "Enable collection in Shopify Settings → Taxes and duties, and display tax-inclusive or clear tax rules before checkout.",
      actionOff: "Keep tax collection OFF for this region in Shopify Settings → Taxes to prevent surprise checkout fees and cart abandonment.",
      ddpOn: "If you include taxes in product prices (DDP), state 'Taxes & Duties Included' in /policies/shipping-policy so AI search quotes match checkout.",
      ddpOff: "No need to register or collect tax yet—keep checkout pricing clean to maximize conversion.",
      ddpCross: "For cross-border parcels (UK ≤ £135 / EU ≤ €150), consider DDP pricing and state 'Taxes & Duties Included' clearly in your shipping policy.",
    },
    zh: {
      headlineOn: `已达到门槛（${regionName}）— 大概率需要注册税务并开启收税。`,
      headlineOff: `未达到门槛（${regionName}）— 暂未触发经济联结（Economic Nexus）。`,
      actionOn: "请在 Shopify 后台「Settings → Taxes and duties」开启收税，并在结账前明示含税价或税费规则，避免买家惊吓弃单。",
      actionOff: "建议在 Shopify 后台「Settings → Taxes」暂时关闭该地区收税，避免结账页突然多出税费吓跑买家。",
      ddpOn: "若采用包税定价（DDP），请在 /policies/shipping-policy 明确写上 Taxes & Duties Included，确保 AI 搜索报价与结账页一致。",
      ddpOff: "当前暂无需注册或开启收税，保持结账价格透明简洁更利于转化。",
      ddpCross: "跨境小包（英国 ≤ £135 / 欧盟 ≤ €150）建议评估 DDP 包税模式，并在运费政策页写明含税说明。",
    },
    ja: {
      headlineOn: `基準達成（${regionName}）— 税務登録と税徴収が必要になる可能性が高いです。`,
      headlineOff: `基準未満（${regionName}）— 現時点ではネクサス未達です。`,
      actionOn: "Shopify管理画面「設定 → 税金と関税」で徴収を有効にし、チェックアウト前に税込価格や税ルールを明示してください。",
      actionOff: "決済時の離脱を防ぐため、この地域の税徴収はオフのままにすることを推奨します。",
      ddpOn: "DDP（税込価格）を使う場合は /policies/shipping-policy に明記し、AI検索の提示価格と一致させてください。",
      ddpOff: "現時点では登録・徴収は不要です。シンプルな決済価格を維持してください。",
      ddpCross: "越境小包（英国 £135以下 / EU €150以下）はDDP方式と配送ポリシーでの明記を検討してください。",
    },
    de: {
      headlineOn: `Schwellenwert erreicht (${regionName}) — Steuerregistrierung & Erhebung voraussichtlich erforderlich.`,
      headlineOff: `Unterhalb des Schwellenwerts (${regionName}) — Noch kein Economic Nexus.`,
      actionOn: "Aktivieren Sie die Steuererhebung unter Shopify Einstellungen → Steuern und Zollgebühren und zeigen Sie Preise transparent vor dem Checkout an.",
      actionOff: "Lassen Sie die Steuererhebung für diese Region vorerst AUS, um unerwartete Checkout-Gebühren und Abbrüche zu vermeiden.",
      ddpOn: "Bei DDP-Preisen (inkl. Steuern) sollte 'Taxes & Duties Included' in /policies/shipping-policy stehen, damit KI-Preise zum Checkout passen.",
      ddpOff: "Noch keine Registrierung nötig — halten Sie den Checkout sauber für bessere Conversion.",
      ddpCross: "Für grenzüberschreitende Sendungen (UK ≤ £135 / EU ≤ €150) empfiehlt sich DDP mit klarem Hinweis in den Versandbedingungen.",
    },
    fr: {
      headlineOn: `Seuil atteint (${regionName}) — Immatriculation et collecte fiscale probablement requises.`,
      headlineOff: `Sous le seuil (${regionName}) — Pas encore de nexus économique.`,
      actionOn: "Activez la collecte dans Shopify Paramètres → Taxes et droits de douane et affichez clairement les règles fiscales avant le paiement.",
      actionOff: "Gardez la collecte des taxes DÉSACTIVÉE pour cette région afin d'éviter les frais surprises et abandons de panier.",
      ddpOn: "En mode DDP (taxes incluses), indiquez 'Taxes & Duties Included' dans /policies/shipping-policy pour aligner les citations IA et le paiement.",
      ddpOff: "Aucune immatriculation requise pour l'instant — gardez un tunnel de paiement simple.",
      ddpCross: "Pour les petits colis transfrontaliers (UK ≤ 135 £ / UE ≤ 150 €), envisagez le DDP avec mention claire dans la politique d'expédition.",
    },
    es: {
      headlineOn: `Umbral alcanzado (${regionName}) — Probablemente requieres registro y cobro fiscal.`,
      headlineOff: `Bajo el umbral (${regionName}) — Aún no hay nexo económico.`,
      actionOn: "Activa el cobro en Shopify Configuración → Impuestos y aranceles y muestra reglas claras antes del pago.",
      actionOff: "Mantén desactivado el cobro de impuestos en esta región para evitar cargos sorpresa y carritos abandonados.",
      ddpOn: "Si usas precios DDP (impuestos incluidos), indica 'Taxes & Duties Included' en /policies/shipping-policy para que las citas IA coincidan con el pago.",
      ddpOff: "Aún no necesitas registrarte ni cobrar impuestos; mantén el checkout limpio.",
      ddpCross: "Para envíos transfronterizos (UK ≤ £135 / UE ≤ €150), evalúa DDP e indícalo claramente en tu política de envíos.",
    },
  };

  const t = copy[lang] || copy.en;
  return {
    reached,
    headline: reached ? t.headlineOn : t.headlineOff,
    action: reached ? t.actionOn : t.actionOff,
    ddpTip: isCrossBorder ? t.ddpCross : reached ? t.ddpOn : t.ddpOff,
  };
}

export function compareWindows(policy: string, fact: string) {
  const days = (text: string) => [...new Set(Array.from(text.matchAll(/\b(\d{1,3})[\s-]*days?\b/gi), m => Number(m[1])))];
  const a = days(policy), b = days(fact);
  if (a.length !== 1 || b.length !== 1) return "Inconclusive. Paste one return window per field, such as 30 days.";
  return (a[0] === b[0] ? "Same day count" : "Different day counts") + " · Policy " + a[0] + " days / fact " + b[0] +
    " days. Check exceptions and business days in Shopify. No changes were published.";
}

export function mentionCount(brand: string, answer: string) {
  const normalized = (s: string) => s.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ");
  const term = normalized(brand);
  if (!term) return 0;
  const text = normalized(answer);
  let total = 0;
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term, i + term.length)) {
    if (!/[\p{L}\p{N}]/u.test(text[i - 1] || "") && !/[\p{L}\p{N}]/u.test(text[i + term.length] || "")) total++;
  }
  return total;
}
