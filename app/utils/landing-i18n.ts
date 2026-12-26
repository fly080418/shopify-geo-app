import { useEffect, useState } from "react";

export type LandingLang = "en" | "zh" | "ja" | "de" | "fr" | "es";

export function usePersistedLang() {
  const [lang, setLangState] = useState<LandingLang>("en");
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("rp_lang") as LandingLang | null;
      if (saved && saved in LANG_LABELS) setLangState(saved);
    } catch {
      // ignore
    }
  }, []);
  const setLang = (next: LandingLang) => {
    setLangState(next);
    try {
      window.localStorage.setItem("rp_lang", next);
    } catch {
      // ignore
    }
  };
  return [lang, setLang] as const;
}

export const LANG_LABELS: Record<LandingLang, string> = {
  en: "English",
  zh: "简体中文",
  ja: "日本語",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
};

export const LANDING_COPY: Record<
  LandingLang,
  {
    navTools: string;
    navGuide: string;
    navCases: string;
    navSample: string;
    navCheck: string;
    kicker: string;
    heroTitle1: string;
    heroTitle2: string;
    heroDesc: string;
    ctaPrice: string;
    ctaRank: string;
    heroNote: string;
    proofTitle: string;
    proofSub: string;
    proofInit: string;
    proofAfter: string;
    proofShopPrice: string;
    proofAiQuote: string;
    proofMatch: string;
    proofMismatch: string;
    proofVerified: string;
    proofMismatchTag: string;
    proofExplore: string;
    videoKicker: string;
    videoTitle: string;
    videoDesc: string;
    videoBtn1: string;
    videoBtn2: string;
    guideKicker: string;
    guideTitle: string;
    guideBadge: string;
    guideCards: Array<{ title: string; body: string; note: string }>;
    casesKicker: string;
    casesTitle: string;
    cases: Array<{ title: string; tag: string; before: string; fix: string; after: string }>;
    faqTitle: string;
    faqs: Array<{ q: string; a: string }>;
    footerNote: string;
  }
> = {
  en: {
    navTools: "Free tools",
    navGuide: "AI Guide",
    navCases: "Case studies",
    navSample: "Sample report",
    navCheck: "Free check →",
    kicker: "AI shopping monitor for Shopify",
    heroTitle1: "When shoppers ask AI, ",
    heroTitle2: "does it quote your store right?",
    heroDesc: "Check what ChatGPT and Perplexity actually say about your Shopify store—whether you get recommended, if your USD price is wrong, and which sources AI cites.",
    ctaPrice: "Check a price free →",
    ctaRank: "Check AI ranking",
    heroNote: "Free 15s check without installing · Detects duplicate JSON-LD conflicts · 0 KB frontend JS & zero theme remnants on uninstall.",
    proofTitle: "Price Guard",
    proofSub: "Interactive example",
    proofInit: "Initial check",
    proofAfter: "After recheck",
    proofShopPrice: "Shopify price",
    proofAiQuote: "AI quote",
    proofMatch: "✓ Matches store price",
    proofMismatch: "↑ $30 above store price",
    proofVerified: "Verified",
    proofMismatchTag: "Mismatch",
    proofExplore: "Explore a sample report",
    videoKicker: "▶ 60-Second Walkthrough",
    videoTitle: "See how RankPulse catches AI price errors & wins citations",
    videoDesc: "Watch how merchants audit ChatGPT & Perplexity answers, spot risky 3rd-party blogs quoting stale prices, and sync clean Product JSON-LD in one click.",
    videoBtn1: "Try Free Price Check →",
    videoBtn2: "View Sample Report ↗",
    guideKicker: "AI Search Guide · What Merchants Need to Know",
    guideTitle: "Why AI skips your store or quotes wrong prices",
    guideBadge: "Free check: 1-time snapshot · Bulk fixes & weekly alerts in App",
    guideCards: [
      {
        title: "01. No-JS Crawler Blind Spot",
        body: "ChatGPT, Perplexity, and Claude crawlers skip client-side JS by default. If your prices or variant specs rely on JS, AI crawlers see incomplete pages.",
        note: "Impact: AI guesses prices from old third-party blogs, causing support disputes.",
      },
      {
        title: "02. Conflicting JSON-LD & Currency Drift",
        body: "Themes, review apps, and SEO plugins inject competing Product schemas—combined with IP currency redirects, AI reads mismatched prices.",
        note: "Impact: Triggers GMC warnings and drops AI shopping recommendation share.",
      },
      {
        title: "03. Off-Page Citations & Missing Policies",
        body: "AI trusts external lists and reviews. Free checks reveal cited sources; paid App plans automate catalog-wide sync and weekly price-error alerts.",
        note: "Action: Run a free check first, then enable 1-click fixes & 48h auto-rechecks.",
      },
    ],
    casesKicker: "Case Studies · Before & After",
    casesTitle: "What changes when stores fix AI visibility",
    cases: [
      {
        title: "Case A · Audio Gear DTC Store",
        tag: "Fixed $30 Mismatch",
        before: "Before: Perplexity cited an outdated promo blog and quoted $159 instead of $129, driving shoppers away and causing support friction.",
        fix: "Fix Applied: Identified the stale 3rd-party source via RankPulse, sent an outreach update, and synced clean server-rendered Product JSON-LD.",
        after: "After 48h: Both Perplexity & ChatGPT switched to quoting the live $129 price with the official storefront cited.",
      },
      {
        title: "Case B · Outdoor Apparel Store",
        tag: "Top 3 Placement",
        before: "Before: Missing from Top 10 AI recommendations for category queries, with thin PDP specs causing AI to guess return rules.",
        fix: "Fix Applied: Added plain-text material/size specs, standardized /policies/refund-policy endpoints, and published /llms.txt.",
        after: "After: Entered Top 3 category recommendations with accurate sizing & return policy citations, cutting expectation-gap returns.",
      },
    ],
    faqTitle: "Frequently asked questions",
    faqs: [
      {
        q: "How do I check if ChatGPT recommends my Shopify store?",
        a: "Enter your store domain and a buyer question in the free checker. It runs a live web-grounded AI answer, shows your position, and lists cited sources.",
      },
      {
        q: "What is an AI price error?",
        a: "An AI price error is when a shopping answer quotes a price or currency that differs from your live Shopify catalog.",
      },
      {
        q: "Do I need to install the Shopify app first?",
        a: "No. The free audit runs without login. Installing RankPulse adds catalog-wide audits, one-click fixes, scheduled monitoring and email alerts.",
      },
    ],
    footerNote: "RankPulse Labs · Built for Shopify Merchants & Agencies",
  },
  zh: {
    navTools: "免费工具",
    navGuide: "AI 科普",
    navCases: "真实案例",
    navSample: "示例报告",
    navCheck: "免费检测 →",
    kicker: "Shopify AI 购物监测与错价守卫",
    heroTitle1: "买家问 AI 时，",
    heroTitle2: "它推不推你的店、报价准不准？",
    heroDesc: "15 秒实测 ChatGPT 和 Perplexity 对你 Shopify 店铺的真实回答：看清有没有推荐你、有没有报出错误价格，以及 AI 到底引用了哪几个网页。",
    ctaPrice: "免费检测错价 →",
    ctaRank: "检测 AI 排名",
    heroNote: "免安装先测 15 秒看结果 · 未经你同意，绝不改动店铺任何代码。",
    proofTitle: "Price Guard 错价守卫",
    proofSub: "交互演示",
    proofInit: "首次检测",
    proofAfter: "修复后复测",
    proofShopPrice: "Shopify 实时价",
    proofAiQuote: "AI 实际报价",
    proofMatch: "✓ 与店铺实时价格一致",
    proofMismatch: "↑ 比店铺真实价格高 $30",
    proofVerified: "已验证",
    proofMismatchTag: "价格不符",
    proofExplore: "查看完整示例报告",
    videoKicker: "▶ 60 秒功能演示",
    videoTitle: "看 RankPulse 如何抓出 AI 错价并抢占推荐位",
    videoDesc: "演示如何排查 ChatGPT 与 Perplexity 回答、标出报价过期的第三方旧博客，并一键同步干净的 Product JSON-LD。",
    videoBtn1: "立即免费测错价 →",
    videoBtn2: "查看示例报告 ↗",
    guideKicker: "AI 搜索科普 · 商家必读",
    guideTitle: "为什么你的独立站做了 SEO，AI 还是不推荐或报错价？",
    guideBadge: "免费检测仅含单次基础体检 · 批量修复与每周监控需安装 App 订阅",
    guideCards: [
      {
        title: "01. JS 渲染盲区（AI 抓不到实时价格）",
        body: "ChatGPT、Perplexity 和 Claude 的实时检索爬虫默认不执行前端 JavaScript。若价格或规格依赖 JS 动态加载，AI 看到的将是残缺页面。",
        note: "后果：AI 被迫去旧测评文章里猜价格，极易报出过期低价引发客诉。",
      },
      {
        title: "02. 多套 JSON-LD 冲突与多币种错乱",
        body: "主题自带一套 Schema，评论插件、SEO 插件又各自注入一套，互相打架；再加上开启 IP 自动跳转币种，导致 AI 读到的价格与 priceCurrency 冲突。",
        note: "后果：触发 Google Merchant Center 警告，AI 推荐权重骤降。",
      },
      {
        title: "03. 站外引用源共识与政策缺失",
        body: "AI 回答购物问题时优先采信第三方榜单和社区口碑。免费检测可查出 AI 引用了哪些外部链接；App 付费版支持全店批量同步与每周错价告警。",
        note: "建议：先用免费检测定位问题，再通过 App 一键修复并开启 48h 自动复测。",
      },
    ],
    casesKicker: "真实案例对比 · Case Studies",
    casesTitle: "修复 AI 数据后，独立站发生了什么变化",
    cases: [
      {
        title: "案例 A · 音频设备 DTC 独立站",
        tag: "消除 $30 错价",
        before: "修复前：Perplexity 引用去年黑五旧测评帖，把官网现价 $129 的耳机报成 $159，导致潜在买家流失、客服频繁收到比价质疑。",
        fix: "修复动作：通过 RankPulse 定位外部过期引用源并联系更新，同时在 Shopify 服务端同步干净的 Product & Offer JSON-LD。",
        after: "48h 后结果：Perplexity 与 ChatGPT 均恢复准确报价 $129，并直接引用品牌官网作为主来源。",
      },
      {
        title: "案例 B · 户外服饰独立站",
        tag: "进入品类前 3 推荐",
        before: "修复前：在品类买家提问中前 10 推荐完全隐身，且商品页缺少材质/尺码结构化字段，导致 AI 乱编退货政策。",
        fix: "修复动作：补齐纯文本材质/尺码参数、规范 /policies/refund-policy 端点，并上线 /llms.txt 目录。",
        after: "结果：成功进入品类前 3 推荐位，AI 回答准确引用官方尺码与 30 天退换货政策，预期落差型退货明显下降。",
      },
    ],
    faqTitle: "常见问题",
    faqs: [
      {
        q: "如何检查 ChatGPT 是否推荐我的 Shopify 店铺？",
        a: "在免费检测页输入你的店铺域名和买家问题，即可实时运行联网 AI 搜索，查看排名位置与引用来源。",
      },
      {
        q: "什么是 AI 价格报错（AI Price Error）？",
        a: "指 AI 购物助手向买家报出的商品价格或币种，与你 Shopify 店铺的实时价格不一致。",
      },
      {
        q: "必须先安装 Shopify App 才能测试吗？",
        a: "不需要。免费检测免登录即可使用；安装 RankPulse App 可解锁全店批量审计、一键修复与每周邮件告警。",
      },
    ],
    footerNote: "RankPulse Labs · 专为 Shopify 商家与代理商打造",
  },
  ja: {
    navTools: "無料ツール",
    navGuide: "AI ガイド",
    navCases: "導入事例",
    navSample: "サンプル",
    navCheck: "無料チェック →",
    kicker: "Shopify向け AI検索・価格監視",
    heroTitle1: "AIが誤認する ",
    heroTitle2: "商品価格を検知。",
    heroDesc: "ChatGPTやPerplexityがあなたのShopifyストアをどう紹介しているか確認し、誤った価格表示や引用元を特定します。",
    ctaPrice: "価格を無料チェック →",
    ctaRank: "AI順位を確認",
    heroNote: "ログイン不要で無料診断。アプリ導入で全商品の一括修正と週次監視が可能。",
    proofTitle: "Price Guard",
    proofSub: "インタラクティブ例",
    proofInit: "初回チェック",
    proofAfter: "修正後の再検証",
    proofShopPrice: "Shopify実価格",
    proofAiQuote: "AIの提示価格",
    proofMatch: "✓ ストア価格と一致",
    proofMismatch: "↑ 実価格より $30 高い",
    proofVerified: "検証済み",
    proofMismatchTag: "価格不一致",
    proofExplore: "サンプルレポートを見る",
    videoKicker: "▶ 60秒デモ",
    videoTitle: "RankPulseがAIの価格誤認を防ぐ仕組み",
    videoDesc: "ChatGPT・Perplexityの回答監査、古い外部ブログの特定、Product JSON-LDのワンクリック同期をご紹介します。",
    videoBtn1: "無料で価格チェック →",
    videoBtn2: "サンプルレポート ↗",
    guideKicker: "AI検索ガイド",
    guideTitle: "SEO対策済みでもAIが誤った価格を出す理由",
    guideBadge: "無料診断は単発スナップショット · 一括修正と週次通知はアプリ版で提供",
    guideCards: [
      {
        title: "01. JSレンダリングの盲点",
        body: "主要なAIクローラーはJavaScriptを実行しません。価格や仕様がJS依存だと、AIは古い外部記事から価格を推測します。",
        note: "影響：誤った安値表示によるサポート対応や返品増加につながります。",
      },
      {
        title: "02. JSON-LDの競合と通貨ズレ",
        body: "テーマや複数アプリのSchemaが競合したり、IPリダイレクトで通貨が切り替わると、AIが価格を誤認します。",
        note: "影響：GMC警告やAIショッピングでの推薦率低下を招きます。",
      },
      {
        title: "03. 外部引用とポリシー整備",
        body: "無料チェックでAIが参照する外部URLを特定。有料プランでは全商品の自動同期と週次アラートを利用できます。",
        note: "推奨：まず無料診断で現状を把握し、48時間後の自動再検証を有効化しましょう。",
      },
    ],
    casesKicker: "導入事例 · Before & After",
    casesTitle: "AIデータ修正後の変化",
    cases: [
      {
        title: "事例 A · オーディオ機器 DTCストア",
        tag: "$30の価格誤認を解消",
        before: "修正前：Perplexityが古いセール記事を引用し、$129の商品を$159と誤表示。",
        fix: "対策：RankPulseで古い引用元を特定・更新依頼し、サーバー側Product JSON-LDを同期。",
        after: "48時間後：公式ストアが引用元となり、正確な$129が表示されるように改善。",
      },
      {
        title: "事例 B · アウトドアアパレル",
        tag: "トップ3推薦入り",
        before: "修正前：カテゴリ検索で圏外。素材や返品ポリシーの欠落によりAIが誤案内。",
        fix: "対策：テキスト仕様表と返品ポリシーURL、/llms.txtを整備。",
        after: "結果：トップ3推薦を獲得し、認識違いによる返品が減少。",
      },
    ],
    faqTitle: "よくある質問",
    faqs: [
      {
        q: "ChatGPTが自社ストアを推薦しているか確認できますか？",
        a: "はい。無料チェッカーにドメインと質問を入力するだけで、リアルタイムのAI回答と順位を確認できます。",
      },
      {
        q: "AI価格エラーとは何ですか？",
        a: "AIショッピング回答が、実際のShopifyカタログとは異なる価格や通貨を提示してしまう現象です。",
      },
      {
        q: "先にShopifyアプリをインストールする必要がありますか？",
        a: "不要です。無料診断はログインなしで利用でき、アプリ導入で自動監視が有効になります。",
      },
    ],
    footerNote: "RankPulse Labs · Shopifyマーチャント・代理店向け",
  },
  de: {
    navTools: "Gratis-Tools",
    navGuide: "KI-Leitfaden",
    navCases: "Fallstudien",
    navSample: "Beispielbericht",
    navCheck: "Gratis-Check →",
    kicker: "KI-Shopping-Monitor für Shopify",
    heroTitle1: "Erkennen Sie Preise, ",
    heroTitle2: "die KI falsch nennt.",
    heroDesc: "Prüfen Sie, was ChatGPT und Perplexity Käufern über Ihren Shop sagen, decken Sie Preisfehler auf und finden Sie die zitierten Quellen.",
    ctaPrice: "Preis gratis prüfen →",
    ctaRank: "KI-Ranking prüfen",
    heroNote: "Kostenloser Check ohne Login. App installieren für Katalog-Monitoring.",
    proofTitle: "Price Guard",
    proofSub: "Interaktives Beispiel",
    proofInit: "Erstprüfung",
    proofAfter: "Nach Korrektur",
    proofShopPrice: "Shopify-Preis",
    proofAiQuote: "KI-Angabe",
    proofMatch: "✓ Stimmt mit Shop überein",
    proofMismatch: "↑ $30 über Shop-Preis",
    proofVerified: "Verifiziert",
    proofMismatchTag: "Abweichung",
    proofExplore: "Beispielbericht ansehen",
    videoKicker: "▶ 60-Sekunden-Demo",
    videoTitle: "So erkennt RankPulse KI-Preisfehler & gewinnt Zitate",
    videoDesc: "Sehen Sie, wie Händler ChatGPT- & Perplexity-Antworten prüfen, veraltete Drittanbieter-Blogs finden und Product JSON-LD mit einem Klick synchronisieren.",
    videoBtn1: "Gratis Preis-Check →",
    videoBtn2: "Beispielbericht ↗",
    guideKicker: "KI-Such-Leitfaden",
    guideTitle: "Warum KI Ihren Shop überspringt oder falsche Preise nennt",
    guideBadge: "Gratis-Check: Einmalige Analyse · Massen-Fixes & Warnungen in der App",
    guideCards: [
      {
        title: "01. No-JS-Crawler-Problem",
        body: "KI-Crawler führen meist kein clientseitiges JavaScript aus. Werden Preise per JS geladen, rät die KI anhand alter Blogs.",
        note: "Folge: Veraltete Preise führen zu Support-Anfragen und Retouren.",
      },
      {
        title: "02. JSON-LD-Konflikte",
        body: "Mehrere SEO- oder Review-Apps erzeugen widersprüchliche Product-Schemas und verwirren KI-Engines bei Währung und Lagerbestand.",
        note: "Folge: GMC-Warnungen und geringere KI-Sichtbarkeit.",
      },
      {
        title: "03. Externe Zitate & Richtlinien",
        body: "Der Gratis-Check zeigt zitierte Drittquellen. Bezahlte App-Pläne automatisieren Katalog-Sync und wöchentliche Preisalarme.",
        note: "Tipp: Erst gratis prüfen, dann 1-Klick-Fix & 48h-Auto-Recheck aktivieren.",
      },
    ],
    casesKicker: "Fallstudien · Vorher & Nachher",
    casesTitle: "Was sich nach der KI-Datenkorrektur ändert",
    cases: [
      {
        title: "Fall A · Audio-DTC-Shop",
        tag: "$30 Preisfehler behoben",
        before: "Vorher: Perplexity zitierte einen alten Promo-Blog mit $159 statt $129.",
        fix: "Maßnahme: Veraltete Quelle über RankPulse gemeldet und sauberes Product JSON-LD synchronisiert.",
        after: "Nach 48h: Beide KI-Engines nennen den Live-Preis von $129 mit Shop-Zitat.",
      },
      {
        title: "Fall B · Outdoor-Bekleidung",
        tag: "Top-3-Platzierung",
        before: "Vorher: Nicht in den Top 10 vertreten; fehlende Specs führten zu falschen Rückgaberichtlinien.",
        fix: "Maßnahme: Klartext-Spezifikationen, /policies/refund-policy und /llms.txt ergänzt.",
        after: "Ergebnis: Top-3-Empfehlung mit korrekten Größen- und Rückgabedaten.",
      },
    ],
    faqTitle: "Häufige Fragen",
    faqs: [
      {
        q: "Wie prüfe ich, ob ChatGPT meinen Shopify-Shop empfiehlt?",
        a: "Geben Sie Ihre Domain und eine Käuferfrage im kostenlosen Checker ein, um Live-Antworten und Quellen zu sehen.",
      },
      {
        q: "Was ist ein KI-Preisfehler?",
        a: "Wenn eine KI-Shopping-Antwort einen Preis oder eine Währung nennt, die vom Live-Shopify-Katalog abweicht.",
      },
      {
        q: "Muss ich zuerst die Shopify-App installieren?",
        a: "Nein. Der kostenlose Check funktioniert ohne Login.",
      },
    ],
    footerNote: "RankPulse Labs · Entwickelt für Shopify-Händler & Agenturen",
  },
  fr: {
    navTools: "Outils gratuits",
    navGuide: "Guide IA",
    navCases: "Études de cas",
    navSample: "Exemple",
    navCheck: "Test gratuit →",
    kicker: "Moniteur d'achat IA pour Shopify",
    heroTitle1: "Détectez les prix ",
    heroTitle2: "erronés par l'IA.",
    heroDesc: "Voyez ce que ChatGPT et Perplexity disent aux acheteurs. Vérifiez vos prix, votre classement et les sources citées.",
    ctaPrice: "Vérifier un prix →",
    ctaRank: "Vérifier le rang IA",
    heroNote: "Test gratuit sans connexion. Installez l'app pour surveiller tout le catalogue.",
    proofTitle: "Price Guard",
    proofSub: "Exemple interactif",
    proofInit: "Test initial",
    proofAfter: "Après correction",
    proofShopPrice: "Prix Shopify",
    proofAiQuote: "Prix cité par l'IA",
    proofMatch: "✓ Conforme au site",
    proofMismatch: "↑ $30 au-dessus du prix",
    proofVerified: "Vérifié",
    proofMismatchTag: "Écart",
    proofExplore: "Voir un rapport exemple",
    videoKicker: "▶ Démo 60 secondes",
    videoTitle: "Comment RankPulse corrige les prix IA et gagne des citations",
    videoDesc: "Découvrez comment auditer ChatGPT et Perplexity, repérer les blogs obsolètes et synchroniser votre Product JSON-LD en un clic.",
    videoBtn1: "Test prix gratuit →",
    videoBtn2: "Voir l'exemple ↗",
    guideKicker: "Guide Recherche IA",
    guideTitle: "Pourquoi l'IA ignore votre boutique ou cite de mauvais prix",
    guideBadge: "Test gratuit : audit ponctuel · Corrections en masse & alertes dans l'App",
    guideCards: [
      {
        title: "01. Angle mort sans JS",
        body: "Les robots IA n'exécutent pas le JS client. Si vos prix dépendent du JS, l'IA devine à partir d'anciens blogs.",
        note: "Impact : Des prix obsolètes entraînent des litiges clients.",
      },
      {
        title: "02. Conflits JSON-LD",
        body: "Plusieurs applications injectant des schémas Product créent des conflits de devise et de stock.",
        note: "Impact : Alertes GMC et baisse des recommandations IA.",
      },
      {
        title: "03. Citations externes & politiques",
        body: "Le test gratuit révèle les sources citées. Les plans payants automatisent la synchronisation et les alertes hebdomadaires.",
        note: "Action : Lancez un test gratuit puis activez la surveillance 48h.",
      },
    ],
    casesKicker: "Études de cas · Avant & Après",
    casesTitle: "L'impact après correction des données IA",
    cases: [
      {
        title: "Cas A · Boutique Audio DTC",
        tag: "Écart de $30 corrigé",
        before: "Avant : Perplexity citait un ancien article affichant $159 au lieu de $129.",
        fix: "Action : Source obsolète identifiée via RankPulse et Product JSON-LD synchronisé.",
        after: "Après 48h : Prix exact de $129 affiché avec citation de la boutique officielle.",
      },
      {
        title: "Cas B · Vêtements Outdoor",
        tag: "Top 3 des recommandations",
        before: "Avant : Absent du Top 10 IA ; spécifications insuffisantes.",
        fix: "Action : Ajout des specs en texte clair, /policies/refund-policy et /llms.txt.",
        after: "Résultat : Entrée dans le Top 3 avec politiques de retour exactes.",
      },
    ],
    faqTitle: "Questions fréquentes",
    faqs: [
      {
        q: "Comment savoir si ChatGPT recommande ma boutique Shopify ?",
        a: "Entrez votre domaine dans notre outil gratuit pour obtenir une réponse IA en direct et les sources citées.",
      },
      {
        q: "Qu'est-ce qu'une erreur de prix IA ?",
        a: "Lorsqu'un assistant IA cite un prix ou une devise différente de votre catalogue Shopify en direct.",
      },
      {
        q: "Dois-je d'abord installer l'application Shopify ?",
        a: "Non, l'audit gratuit fonctionne sans connexion.",
      },
    ],
    footerNote: "RankPulse Labs · Conçu pour les marchands et agences Shopify",
  },
  es: {
    navTools: "Herramientas",
    navGuide: "Guía IA",
    navCases: "Casos de éxito",
    navSample: "Informe ejemplo",
    navCheck: "Prueba gratis →",
    kicker: "Monitor de compras IA para Shopify",
    heroTitle1: "Detecta los precios ",
    heroTitle2: "que la IA cita mal.",
    heroDesc: "Mira qué dicen ChatGPT y Perplexity a los compradores. Verifica precios, posicionamiento y fuentes citadas.",
    ctaPrice: "Revisar precio gratis →",
    ctaRank: "Ver ranking IA",
    heroNote: "Pruebas gratis sin registro. Instala la app para monitoreo continuo.",
    proofTitle: "Price Guard",
    proofSub: "Ejemplo interactivo",
    proofInit: "Revisión inicial",
    proofAfter: "Tras corrección",
    proofShopPrice: "Precio Shopify",
    proofAiQuote: "Cita de la IA",
    proofMatch: "✓ Coincide con la tienda",
    proofMismatch: "↑ $30 por encima",
    proofVerified: "Verificado",
    proofMismatchTag: "Error",
    proofExplore: "Ver informe de ejemplo",
    videoKicker: "▶ Demo de 60 segundos",
    videoTitle: "Cómo RankPulse detecta errores de precio IA y gana citas",
    videoDesc: "Audita respuestas de ChatGPT y Perplexity, detecta blogs antiguos con precios erróneos y sincroniza tu Product JSON-LD en un clic.",
    videoBtn1: "Probar gratis →",
    videoBtn2: "Ver ejemplo ↗",
    guideKicker: "Guía de Búsqueda IA",
    guideTitle: "Por qué la IA omite tu tienda o cita precios incorrectos",
    guideBadge: "Prueba gratis: análisis puntual · Correcciones masivas y alertas en la App",
    guideCards: [
      {
        title: "01. Punto ciego sin JS",
        body: "Los rastreadores de IA omiten el JS del cliente. Si tus precios dependen de JS, la IA adivina desde blogs antiguos.",
        note: "Impacto: Precios desactualizados generan quejas y devoluciones.",
      },
      {
        title: "02. Conflictos de JSON-LD",
        body: "Múltiples apps inyectando esquemas Product confunden a la IA sobre moneda e inventario.",
        note: "Impacto: Menor visibilidad en recomendaciones de compra IA.",
      },
      {
        title: "03. Citas externas y políticas",
        body: "La prueba gratis muestra las fuentes citadas. Los planes de pago automatizan la sincronización y alertas semanales.",
        note: "Acción: Haz una prueba gratis y activa la reverificación en 48h.",
      },
    ],
    casesKicker: "Casos de éxito · Antes y Después",
    casesTitle: "Qué cambia al corregir los datos para IA",
    cases: [
      {
        title: "Caso A · Tienda DTC de Audio",
        tag: "Error de $30 corregido",
        before: "Antes: Perplexity citaba un blog antiguo con $159 en lugar de $129.",
        fix: "Solución: Fuente obsoleta localizada con RankPulse y Product JSON-LD sincronizado.",
        after: "Tras 48h: Precio exacto de $129 citando la tienda oficial.",
      },
      {
        title: "Caso B · Ropa Outdoor",
        tag: "Top 3 en recomendaciones",
        before: "Antes: Fuera del Top 10 IA y especificaciones incompletas.",
        fix: "Solución: Especificaciones en texto plano, /policies/refund-policy y /llms.txt.",
        after: "Resultado: Entrada al Top 3 con políticas de devolución exactas.",
      },
    ],
    faqTitle: "Preguntas frecuentes",
    faqs: [
      {
        q: "¿Cómo saber si ChatGPT recomienda mi tienda Shopify?",
        a: "Ingresa tu dominio en nuestro verificador gratuito para ver respuestas en vivo y fuentes citadas.",
      },
      {
        q: "¿Qué es un error de precio IA?",
        a: "Cuando un asistente IA cita un precio o moneda diferente al catálogo real de Shopify.",
      },
      {
        q: "¿Necesito instalar la app de Shopify primero?",
        a: "No. La auditoría gratuita funciona sin iniciar sesión.",
      },
    ],
    footerNote: "RankPulse Labs · Creado para tiendas y agencias Shopify",
  },
};

export const EXTRA_COPY: Record<
  LandingLang,
  {
    howHeading: string;
    howTitle: string;
    stripText: string;
    freeToolsSub: string;
    steps: Array<{ n: string; title: string; body: string }>;
    features: Array<{ name: string; detail: string }>;
  }
> = {
  en: {
    howHeading: "How it works",
    howTitle: "Check, fix and recheck",
    stripText: "In the Shopify app, audit your catalog, publish structured product data and FAQs, and schedule price checks.",
    freeToolsSub: "Check one question at a time",
    steps: [
      { n: "01", title: "Run a free check", body: "See what Perplexity or ChatGPT Search says about your store for a real buyer question and whether AI crawlers can read your product pages." },
      { n: "02", title: "Find the gaps AI can't read", body: "Check robots.txt, no-JS price markup, JSON-LD, FAQ coverage and missing product fields." },
      { n: "03", title: "Fix once, verify again", body: "Inside Shopify, publish verified Product + Offer + FAQPage JSON-LD in one click, then re-run the same check." },
    ],
    features: [
      { name: "Check a price", detail: "Compare an AI quote with your product’s USD price." },
      { name: "Check your ranking", detail: "See which brands appear for a buyer’s question." },
      { name: "Explore the evidence", detail: "Open a sample report with citations and fixes." },
    ],
  },
  zh: {
    howHeading: "工作原理",
    howTitle: "检测、修复并复测",
    stripText: "在 Shopify 应用内审计全店目录、一键发布结构化商品数据与 FAQ，并设置定时价格巡检。",
    freeToolsSub: "一次解决一个具体问题",
    steps: [
      { n: "01", title: "运行免费检测", body: "查看 Perplexity 或 ChatGPT 对真实买家问题的回答，了解谁抢了你的推荐位，以及 AI 爬虫能否读取你的商品页。" },
      { n: "02", title: "定位 AI 读不到的盲区", body: "检查 robots.txt、No-JS 价格标记、JSON-LD、FAQ 覆盖率及缺失的商品字段。" },
      { n: "03", title: "一键修复并复测验证", body: "在 Shopify 应用内一键发布已校验的 Product + Offer + FAQPage JSON-LD，并复测确认 AI 回答已更新。" },
    ],
    features: [
      { name: "检测错价", detail: "对比 AI 报价与你商品的真实美元售价。" },
      { name: "检测 AI 排名", detail: "查看买家提问时 AI 推荐了哪些品牌。" },
      { name: "查看实证样本", detail: "打开带引用来源与修复建议的示例报告。" },
    ],
  },
  ja: {
    howHeading: "仕組み",
    howTitle: "診断・修正・再検証",
    stripText: "Shopifyアプリ内でカタログ全体を監査し、構造化データとFAQをワンクリック公開して定期チェックを設定できます。",
    freeToolsSub: "1つずつ課題を診断",
    steps: [
      { n: "01", title: "無料チェックを実行", body: "PerplexityやChatGPTが実際の購入者質問にどう答えるか、AIクローラーが商品ページを読めるか確認します。" },
      { n: "02", title: "AIが読めない欠損を特定", body: "robots.txt、No-JS価格マークアップ、JSON-LD、FAQ、不足フィールドを検出します。" },
      { n: "03", title: "ワンクリック修正と再検証", body: "Shopify内でProduct + Offer + FAQPage JSON-LDを公開し、同じ質問で回答変化を再確認します。" },
    ],
    features: [
      { name: "価格チェック", detail: "AIの提示価格とストアのUSD実価格を比較。" },
      { name: "AI順位チェック", detail: "購入者の質問でどのブランドが推薦されるか確認。" },
      { name: "サンプルを見る", detail: "引用元と修正案付きのサンプルレポートを開く。" },
    ],
  },
  de: {
    howHeading: "So funktioniert's",
    howTitle: "Prüfen, beheben und erneut testen",
    stripText: "Prüfen Sie in der Shopify-App Ihren gesamten Katalog, veröffentlichen Sie strukturierte Daten & FAQs und planen Sie Preischecks.",
    freeToolsSub: "Eine Frage nach der anderen prüfen",
    steps: [
      { n: "01", title: "Gratis-Check starten", body: "Sehen Sie, was Perplexity oder ChatGPT zu einer Käuferfrage sagen und ob KI-Crawler Ihre Seiten lesen können." },
      { n: "02", title: "Lücken finden", body: "Prüfen Sie robots.txt, No-JS-Preise, JSON-LD, FAQs und fehlende Produktfelder." },
      { n: "03", title: "Beheben & verifizieren", body: "Veröffentlichen Sie Product + Offer + FAQPage JSON-LD mit einem Klick in Shopify und testen Sie erneut." },
    ],
    features: [
      { name: "Preis prüfen", detail: "KI-Preisangabe mit Ihrem USD-Shoppreis vergleichen." },
      { name: "KI-Ranking prüfen", detail: "Sehen, welche Marken bei Käuferfragen erscheinen." },
      { name: "Beispiele ansehen", detail: "Beispielbericht mit Quellen und Fixes öffnen." },
    ],
  },
  fr: {
    howHeading: "Comment ça marche",
    howTitle: "Vérifier, corriger et retester",
    stripText: "Dans l'app Shopify, auditez votre catalogue, publiez vos données structurées et FAQ, et planifiez des contrôles de prix.",
    freeToolsSub: "Testez une question à la fois",
    steps: [
      { n: "01", title: "Lancer un test gratuit", body: "Voyez ce que Perplexity ou ChatGPT répondent aux acheteurs et si les robots IA lisent vos fiches." },
      { n: "02", title: "Identifier les manques", body: "Vérifiez robots.txt, prix sans JS, JSON-LD, FAQ et champs produits manquants." },
      { n: "03", title: "Corriger et revérifier", body: "Publiez votre JSON-LD Product + Offer + FAQPage en un clic dans Shopify puis retestez." },
    ],
    features: [
      { name: "Vérifier un prix", detail: "Comparez le prix cité par l'IA à votre prix USD." },
      { name: "Vérifier le rang", detail: "Voyez quelles marques apparaissent pour une requête." },
      { name: "Voir les preuves", detail: "Ouvrez un rapport exemple avec sources et correctifs." },
    ],
  },
  es: {
    howHeading: "Cómo funciona",
    howTitle: "Revisa, corrige y vuelve a verificar",
    stripText: "En la app de Shopify, audita tu catálogo, publica datos estructurados y FAQs, y programa revisiones de precios.",
    freeToolsSub: "Revisa una pregunta a la vez",
    steps: [
      { n: "01", title: "Haz una prueba gratis", body: "Mira qué dicen Perplexity o ChatGPT ante una pregunta real y si los rastreadores IA leen tus productos." },
      { n: "02", title: "Detecta lo que falta", body: "Revisa robots.txt, precios sin JS, JSON-LD, FAQs y campos faltantes del producto." },
      { n: "03", title: "Corrige y verifica", body: "Publica JSON-LD de Product + Offer + FAQPage en un clic dentro de Shopify y vuelve a probar." },
    ],
    features: [
      { name: "Revisar precio", detail: "Compara la cita de la IA con tu precio real en USD." },
      { name: "Ver ranking IA", detail: "Descubre qué marcas aparecen ante preguntas de compra." },
      { name: "Ver evidencia", detail: "Abre un informe de ejemplo con citas y soluciones." },
    ],
  },
};
