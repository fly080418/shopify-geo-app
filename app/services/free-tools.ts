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
  { slug: "shopify-policy-tax-generator", title: "Return, Shipping & Tax Policy + JSON-LD Generator", mode: "compliance",
    detail: "Generate copy-ready English Return & Shipping/Tax policies, US/EU/UK tax & chargeback checklists, plus Shopify hasMerchantReturnPolicy & shippingDetails JSON-LD." },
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

export interface ComplianceInput {
  storeName: string;
  domain: string;
  supportEmail: string;
  market: "US" | "EU" | "UK" | "GLOBAL";
  returnDays: number;
  returnFees: "free" | "customer" | "defective_only";
  handlingDays: number;
  transitMinDays: number;
  transitMaxDays: number;
  freeShippingMin: number;
  shippingRate: number;
  currency: "USD" | "EUR" | "GBP";
  taxMode: "ddp" | "ddu" | "ioss";
  lang: TaxLang;
}

export function generateCompliancePack(input: ComplianceInput) {
  const store = input.storeName.trim() || "Your Store";
  const cleanDomain = (input.domain.trim() || "yourstore.com")
    .replace(/^https?:\/\//i, "")
    .replace(/\/.*$/, "");
  const siteUrl = `https://${cleanDomain}`;
  const email = input.supportEmail.trim() || `support@${cleanDomain}`;
  const returnDays = Math.max(7, Math.min(365, Math.round(input.returnDays || 30)));
  const handlingDays = Math.max(1, Math.min(14, Math.round(input.handlingDays || 2)));
  const transitMin = Math.max(1, Math.min(30, Math.round(input.transitMinDays || 5)));
  const transitMax = Math.max(transitMin, Math.min(45, Math.round(input.transitMaxDays || 10)));
  const freeMin = Math.max(0, Number(input.freeShippingMin) || 0);
  const flatRate = Math.max(0, Number(input.shippingRate) || 0);
  const currency = input.currency || "USD";
  const sym = currency === "EUR" ? "€" : currency === "GBP" ? "£" : "$";
  const today = new Date().toISOString().slice(0, 10);

  const marketLabelMap: Record<ComplianceInput["market"], string> = {
    US: "United States",
    EU: "European Union",
    UK: "United Kingdom",
    GLOBAL: "United States, European Union, United Kingdom & Worldwide",
  };
  const countryCodesMap: Record<ComplianceInput["market"], string[]> = {
    US: ["US"],
    EU: ["DE", "FR", "IT", "ES", "NL"],
    UK: ["GB"],
    GLOBAL: ["US", "GB", "DE", "FR", "CA", "AU"],
  };

  const returnFeeCopy =
    input.returnFees === "free"
      ? "Return shipping is FREE on eligible returns—we provide a prepaid return label once your request is approved."
      : input.returnFees === "customer"
        ? "Customers are responsible for return shipping costs unless the item arrived damaged, defective, or incorrect."
        : "If an item arrives damaged, defective, or incorrect, we cover 100% of return shipping. For change-of-mind returns, customers cover return postage.";

  const returnFeeSchema =
    input.returnFees === "free"
      ? "https://schema.org/FreeReturn"
      : "https://schema.org/ReturnShippingFees";

  const taxPolicyParagraph =
    input.taxMode === "ddp"
      ? `Taxes & Duties Included (DDP): All eligible orders to ${marketLabelMap[input.market]} ship Delivered Duty Paid (DDP). Applicable import duties, VAT, and sales taxes are included or calculated transparently at checkout—no surprise customs fees upon delivery.`
      : input.taxMode === "ioss"
        ? `EU IOSS / UK VAT Pre-Collected: For qualifying orders (EU ≤ €150 / UK ≤ £135), VAT is collected upfront at checkout under IOSS/UK VAT rules so parcels clear customs smoothly without carrier handling surcharges. Orders above threshold may incur local import duties payable by the recipient.`
        : `Import Duties & Taxes (DDU): Product prices exclude local import duties, VAT, or customs fees unless explicitly collected at checkout. Any destination customs charges are the responsibility of the recipient.`;

  const shippingRateLine =
    freeMin > 0
      ? `Standard shipping is ${sym}${flatRate.toFixed(2)}, and FREE on orders over ${sym}${freeMin.toFixed(2)}.`
      : flatRate === 0
        ? "We offer FREE standard shipping on all eligible orders."
        : `Standard flat-rate shipping is ${sym}${flatRate.toFixed(2)}.`;

  const returnPolicyEn = `Return & Refund Policy — ${store}
Last updated: ${today}

1. Return Window
We accept returns within ${returnDays} days of delivery for items that are unused, unworn, in their original packaging, and with all tags attached.

2. How to Start a Return
To request a return, email us at ${email} with your order number, item(s), and reason for return. Returns sent back without prior authorization cannot be accepted.

3. Return Shipping & Fees
${returnFeeCopy}

4. Damaged, Defective, or Wrong Items
Please inspect your order upon delivery and contact ${email} within 7 days with clear photos if the item is defective, damaged, or incorrect so we can replace or refund it promptly.

5. Refunds & Processing Time
Once we receive and inspect your return, we will notify you by email. Approved refunds are issued to your original payment method within 5–7 business days.

6. Non-Returnable Items
Custom/personalized goods, gift cards, and final-sale clearance items are not eligible for return unless defective.

Contact: ${email} · Website: ${siteUrl}`;

  const shippingTaxPolicyEn = `Shipping, Tax & Duties Policy — ${store}
Last updated: ${today}

1. Order Processing Time
All orders are processed within ${handlingDays} business day(s) (excluding weekends and holidays). You will receive a shipping confirmation email with a live tracking number once dispatched.

2. Delivery Regions & Estimated Transit Time
Target shipping region(s): ${marketLabelMap[input.market]}.
Estimated delivery time: ${transitMin}–${transitMax} business days after dispatch.
${shippingRateLine}

3. Taxes, VAT & Customs Duties
${taxPolicyParagraph}

4. Order Tracking & Lost Packages
Every shipment includes carrier tracking. If your package shows no movement for 7+ business days or arrives damaged, contact ${email} and we will open a carrier investigation immediately.

5. Address Accuracy
Please verify your shipping address before checkout. We cannot be held responsible for packages delivered to an incorrect address provided at checkout.

Contact: ${email} · Website: ${siteUrl}`;

  const isZh = input.lang === "zh";
  const checklist: Array<{ title: string; detail: string; priority: "high" | "medium" }> = [
    ...(input.market === "US" || input.market === "GLOBAL"
      ? [
          {
            title: isZh ? "美国各州销售税 Economic Nexus 避坑" : "US Sales Tax Economic Nexus Guardrail",
            detail: isZh
              ? "多数美国州起征点为年销 $100,000 或 200 单（加州/德州/纽约为 $500,000）。未达门槛前切勿盲目在 Shopify 开启全美收税，避免结账页突然加税导致弃单。"
              : "Most US states trigger nexus at $100k sales or 200 orders/yr ($500k in CA/TX/NY). Keep tax collection OFF in states below threshold to avoid checkout drop-offs.",
            priority: "high" as const,
          },
        ]
      : []),
    ...(input.market === "EU" || input.market === "GLOBAL"
      ? [
          {
            title: isZh ? "欧盟 IOSS（€150 小包规则）与 DDP 一致性" : "EU IOSS (€150 Rule) & DDP Price Alignment",
            detail: isZh
              ? "发往欧盟 ≤€150 订单建议走 IOSS 预缴 VAT 或 DDP 包税专线，并在 /policies/shipping-policy 明确标注包税，避免清关二次收费引发拒付，同时让 AI 搜索报价与结账价一致。"
              : "For EU parcels ≤€150, use IOSS or DDP shipping and state 'Taxes & Duties Included' clearly in /policies/shipping-policy to prevent customs chargebacks and AI price mismatches.",
            priority: "high" as const,
          },
        ]
      : []),
    ...(input.market === "UK" || input.market === "GLOBAL"
      ? [
          {
            title: isZh ? "英国 UK VAT（£135 规则）合规提醒" : "UK VAT (£135 Consignment Rule)",
            detail: isZh
              ? "英国对价值 ≤£135 的跨境直邮商品要求在销售环节（结账页）代收 20% VAT（或通过 DDP 含税定价），超过 £135 则按进口环节征税。"
              : "UK requires point-of-sale VAT collection on overseas consignments ≤£135 (or transparent VAT-inclusive DDP pricing); orders above £135 are taxed at import.",
            priority: "high" as const,
          },
        ]
      : []),
    {
      title: isZh ? "PayPal / Stripe 防拒付（Chargeback）必备 4 件套" : "PayPal & Stripe Chargeback Prevention Pack",
      detail: isZh
        ? "① 页脚固定放置 Return/Shipping/Privacy 政策直链；② 结账前勾选同意政策；③ 100% 上传带妥投签收的国际物流追踪号；④ 客服邮箱 24h 内响应，减少未联系直接争议。"
        : "(1) Link Return/Shipping/Privacy in footer; (2) Keep clear delivery estimates before checkout; (3) Upload tracked carrier numbers on 100% of orders; (4) Reply within 24h to cut friendly fraud.",
      priority: "high" as const,
    },
    {
      title: isZh ? "Shopify GEO / AI 搜索结构化同步" : "Shopify GEO & AI Shopping Schema Sync",
      detail: isZh
        ? "把右侧生成的 hasMerchantReturnPolicy + shippingDetails JSON-LD 贴进 Shopify 主题，同时保持后台 Settings → Policies 与 Sales channels → Agentic 里的退货天数完全一致。"
        : "Paste the generated hasMerchantReturnPolicy + shippingDetails JSON-LD into your Shopify theme and keep return days 100% identical across /policies/refund-policy and Agentic Knowledge Base.",
      priority: "medium" as const,
    },
  ];

  const jsonLdObj = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: store,
    url: siteUrl,
    email,
    hasMerchantReturnPolicy: {
      "@type": "MerchantReturnPolicy",
      applicableCountry: countryCodesMap[input.market],
      returnPolicyCategory: "https://schema.org/MerchantReturnFiniteReturnWindow",
      merchantReturnDays: returnDays,
      returnMethod: "https://schema.org/ReturnByMail",
      returnFees: returnFeeSchema,
    },
    shippingDetails: {
      "@type": "OfferShippingDetails",
      shippingRate: {
        "@type": "MonetaryAmount",
        value: freeMin > 0 && flatRate === 0 ? "0" : flatRate.toFixed(2),
        currency,
      },
      shippingDestination: countryCodesMap[input.market].map((code) => ({
        "@type": "DefinedRegion",
        addressCountry: code,
      })),
      deliveryTime: {
        "@type": "ShippingDeliveryTime",
        handlingTime: {
          "@type": "QuantitativeValue",
          minValue: 1,
          maxValue: handlingDays,
          unitCode: "DAY",
        },
        transitTime: {
          "@type": "QuantitativeValue",
          minValue: transitMin,
          maxValue: transitMax,
          unitCode: "DAY",
        },
      },
    },
  };

  const jsonLdScript = `<script type="application/ld+json">\n${JSON.stringify(jsonLdObj, null, 2)}\n</script>`;

  return {
    returnPolicyEn,
    shippingTaxPolicyEn,
    checklist,
    jsonLdScript,
  };
}
