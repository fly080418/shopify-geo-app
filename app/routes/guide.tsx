import { useState } from "react";
import { Link } from "@remix-run/react";
import { LANG_LABELS, usePersistedLang, type LandingLang } from "../utils/landing-i18n";

export default function GuidePage() {
  const [lang, setLang] = usePersistedLang();
  const [activeArticle, setActiveArticle] = useState(0);
  const zh = lang === "zh";

  const articles = [
    {
      id: "price-errors",
      tag: zh ? "深度长文 · 价格与归因" : "Deep Dive · Pricing & Attribution",
      title: zh
        ? "为什么 ChatGPT 和 Perplexity 总会报错你的 Shopify 价格？（完整排查与修复指南）"
        : "Why ChatGPT & Perplexity Quote Wrong Shopify Prices (Complete Playbook)",
      readTime: zh ? "阅读约 6 分钟" : "6 min read",
      image: "/guide/price-guard.jpg",
      imageCaption: zh
        ? "图 1：RankPulse Price Guard 对比店铺实时售价与 AI 回答报价的真实差异"
        : "Fig 1: Comparing live Shopify storefront pricing against AI-quoted prices",
      paragraphs: zh
        ? [
            "越来越多 Shopify 商家发现一个诡异的现象：顾客拿着 ChatGPT 的截图来找客服，要求按照 AI 报出的“$24”或“去年黑五折扣价”匹配价格，而你的独立站实际售价早就调到了 $34。更糟糕的是，很多商家明明在后台改了价格，为什么 AI 还是死咬着旧价格不放？",
            "核心原因有三个：第一，目前主流 AI 搜索爬虫（如 OAI-SearchBot、PerplexityBot）默认不执行前端 JavaScript。如果你的商品价格、促销倒计时或变体切换依赖前端 JS 渲染，AI 爬虫抓到的就是残缺页面，只能退而求其次去引用几个月前的第三方测评博客或 Deal 站缓存。",
            "第二，Shopify 店铺普遍存在“多套 JSON-LD 打架”问题。主题自带一套 Product Schema，评论插件又注入一套，SEO 插件再注入一套。多个互相冲突的 offers 节点会让 AI 引擎直接迷失，甚至抓错 compare_at_price（划线原价）或默认变体的最低价。",
            "第三，多币种与自动 IP 重定向陷阱。很多独立站开启了基于访客 IP 的强制国家/币种跳转。当位于美国数据中心的 AI 爬虫访问你的欧洲主站时，页面被强制跳到了 USD，而 JSON-LD 里的 priceCurrency 却依然输出 EUR，这不仅会触发 Google Merchant Center 警告，还会让 AI 在回答里把币种和数字彻底混在一起。",
            "如何彻底解决？建议按这 4 步执行：① 确保实时售价与币种直接渲染在服务端原始 HTML 中；② 清理冲突的第三方 Schema，只保留唯一与 Shopify Admin 变体 1:1 同步的 Product JSON-LD；③ 促销结束后及时在后台清理过期的 compare_at_price；④ 用 RankPulse 免费检测查出 AI 引用的外部旧文章 URL，主动联系对方更新报价，并在 48–72 小时后复测确认生效。",
          ]
        : [
            "More Shopify merchants are running into a frustrating new support ticket: a shopper arrives with a ChatGPT screenshot demanding an outdated $24 promo price when your live store price has been $34 for months.",
            "Why does this happen even after you update Shopify Admin? First, major AI search crawlers (OAI-SearchBot, PerplexityBot) skip client-side JavaScript by default. If your live price or variant selector relies on JS hydration, crawlers see an incomplete page and fall back to stale third-party blogs or deal sites.",
            "Second, conflicting JSON-LD schemas are everywhere on Shopify. Your theme injects one Product schema, your review app injects another, and your SEO plugin adds a third. Conflicting offers nodes confuse AI engines—often causing them to quote an old compare-at price or the cheapest variant instead of the flagship SKU.",
            "Third, forced geo-IP currency redirects break crawler consistency. When a US-based AI crawler hits your store and gets redirected to USD while your JSON-LD still outputs EUR, AI assistants mix up currencies and numbers.",
            "The 4-step fix: (1) Render live price and currency in server-side HTML; (2) Remove duplicate Product JSON-LD so one authoritative schema syncs 1:1 with Shopify Admin; (3) Clean up expired compare_at_price values right after sales end; (4) Audit cited 3rd-party URLs with RankPulse, send price-correction outreach, and recheck after 48–72 hours.",
          ],
    },
    {
      id: "pdp-7-fields",
      tag: zh ? "实战清单 · 商品详情页" : "Playbook · Product Pages",
      title: zh
        ? "2026 Shopify 商品页怎么写，才能同时拿下买家转化和 AI 推荐？（7 项必备字段）"
        : "How to Write a Shopify Product Page That Wins Both Buyers and AI Search (7 Fields)",
      readTime: zh ? "阅读约 5 分钟" : "5 min read",
      image: "/guide/scorecard-demo.jpg",
      imageCaption: zh
        ? "图 2：RankPulse AI Visibility Scorecard 诊断你的店铺在 Perplexity 中的推荐位与技术缺失"
        : "Fig 2: RankPulse AI Visibility Scorecard auditing Perplexity placement and storefront signals",
      paragraphs: zh
        ? [
            "很多独立站的商品详情页还停留在“品牌画册”思维：开头一段空洞的 'Leading brand with premium quality'，中间放几张带文字的图片，把尺码表和退换货说明藏在折叠标签里。人类买家可能勉强翻一翻，但 AI 购物助手根本读不懂。",
            "在 AI 购物时代，一个高转化的商品页本质上是一份“结构化事实说明书”。以下是决定 ChatGPT 和 Perplexity 是否推荐你的 7 项核心字段：",
            "1. 首屏纯文本定位：在描述前 50 个字写清品类、适用人群与核心材质；2. 服务端渲染实时价格（No-JS）：绝不把价格藏在异步脚本里；3. 原生 HTML 规格表：把尺寸（厘米/英寸）、材质成分、适配型号写进纯文本表格而不是图片；4. 真实使用场景标签：明确写出适合哪些买家场景（如 '适合宽脚型'、'可登机尺寸'），方便 AI 匹配长尾提问。",
            "5. 干净的 /policies 政策端点：保持 /policies/refund-policy 与 /policies/shipping-policy 清晰可读，避免 AI 乱编退货规则引发高退货率；6. 可验证的对比与评价上下文；7. 唯一同步的 Offer JSON-LD 与根目录 /llms.txt 目录。",
          ]
        : [
            "Most Shopify product pages are still built like brand brochures: generic 'premium quality' slogans, text trapped inside PNG images, and size charts hidden inside JS accordions. AI shopping assistants cannot parse those signals.",
            "In 2026, a high-converting PDP is a structured fact sheet. Here are the 7 essential fields that determine whether ChatGPT and Perplexity recommend your store:",
            "1. Above-the-fold plain-text positioning (state category, target buyer, and material in the first 50 tokens); 2. Server-rendered live price & currency (No-JS); 3. Plain HTML spec tables (dimensions, materials, compatibility—never PNG-only); 4. Concrete use-case labels so AI can match long-tail buyer prompts.",
            "5. Crawlable /policies/refund-policy and /policies/shipping-policy endpoints to prevent AI return-policy hallucinations; 6. Verifiable social proof; 7. One clean Offer JSON-LD synced with Shopify Admin plus a root /llms.txt directory.",
          ],
    },
    {
      id: "ai-attribution",
      tag: zh ? "流量与归因 · 运营必看" : "Growth & Analytics · Attribution",
      title: zh
        ? "为什么 ChatGPT 带来了高意向订单，你的 GA4 却显示为 Direct？"
        : "Why High-Intent ChatGPT Orders Show Up as 'Direct' in GA4 (And How to Track Them)",
      readTime: zh ? "阅读约 4 分钟" : "4 min read",
      image: "/guide/price-guard.jpg",
      imageCaption: zh
        ? "图 3：结合 Shopify 原生 Order Conversion Summary 与归因脚本排查 AI 流量落差"
        : "Fig 3: Cross-checking AI referrals against Shopify native order conversion reports",
      paragraphs: zh
        ? [
            "根据行业对上亿次 GA4 会话的统计，虽然目前 AI 直接引荐点击量仅占 Google 自然搜索的约 0.62%，但 ChatGPT 导流买家的转化率高达 13.8%（Google 自然搜索仅 3.02%）。然而很多商家在后台却看不到这批高价值订单，因为它们全掉进了 'Direct'（直接访问）里。",
            "导致归因丢失的常见原因有三个：① 买家从 ChatGPT App 内点击跳转到浏览器，或者先点击动态 'Buy it now' 按钮跳过 /cart 购物车页，导致传统的购物车属性脚本来不及写入；② Cookie Consent（隐私同意弹窗）延迟加载，阻断了首屏归因脚本；③ Shopify 跨域名结账跳转时丢失了 utm_source=chatgpt.com 参数。",
            "实战排查建议：把 Shopify 后台原生的 Order Conversion Summary 当作基准线。如果原生报表显示转化稳定，但你的 GA4 或归因脚本数据突然断崖下跌，说明不是商品页出了问题，而是主题更新、隐私弹窗或结账跳转把追踪脚本拦截了。",
          ]
        : [
            "Industry data across 145M+ GA4 sessions shows that while AI referral volume is still ~0.62% of Google search, ChatGPT traffic converts at 13.8% vs. 3.02% for organic search. Yet many merchants miss these orders because they get misclassified as 'Direct' in GA4.",
            "Three common culprits: (1) Dynamic 'Buy it now' buttons bypass /cart before cart-attribute scripts fire; (2) Cookie consent banners block first-party attribution on landing; (3) Cross-domain checkout redirects strip utm_source=chatgpt.com.",
            "Practical habit: Use Shopify's native Order Conversion Summary as your baseline. If native conversions hold steady while GA4 AI-attributed orders suddenly drop, inspect your theme embed and consent banner instead of rewriting product pages.",
          ],
    },
    {
      id: "jsonld-too-many-cooks",
      tag: zh ? "工程排雷 · 结构化数据" : "Engineering · Structured Data",
      title: zh
        ? "JSON-LD 多插件打架与变体坍塌：为什么超 70% 的 Shopify 店铺被 AI 跳过？"
        : "JSON-LD 'Too Many Cooks' & Variant Collapse: Why 70%+ of Shopify Stores Get Skipped",
      readTime: zh ? "阅读约 6 分钟" : "6 min read",
      image: "/guide/scorecard-demo.jpg",
      imageCaption: "",
      paragraphs: zh
        ? [
            "2026 年电商工程审计显示，超过 70% 的 Shopify 店铺未能在 JSON-LD 中干净映射多变体（导致 AI 无法核实特定尺码/颜色的真实价格与库存）；89% 的默认 Shopify 商品未通过基础 AI 就绪度测试。",
            "在典型的 Shopify 店铺中，主题自带一套 Product JSON-LD，评论插件（Judge.me / Loox / Stamped）注入一套，SEO 插件再注入一套。当多个互相冲突的 @id、不同的 priceCurrency 或过期的 compare_at_price 同时出现时，AI 引擎会触发“全部不信任”机制，直接跳过该商品。",
            "4 步实操修复：① 在商品页源码检索 \"@type\": \"Product\" 清理多头注码，关闭评论插件自带的 Product 包装只保留 AggregateRating；② 从扁平 Product 升级为 ProductGroup + hasVariant，为每个子变体输出独立 sku、Barcode(gtin) 与实时价格；③ 确保 priceCurrency 随 Shopify Markets 动态输出，促销结束立即清理过期 compare_at_price；④ 用 curl 检查原始 HTML 字节再用带约束的长尾词复测。",
          ]
        : [
            "2026 engineering audits show 70%+ of Shopify stores fail to map multi-variant products cleanly in JSON-LD, and 89% of default Shopify products fail basic AI readiness checks.",
            "In a typical store, the theme, review app (Judge.me, Loox, Stamped), and SEO plugin each inject competing Product schemas. When conflicting @id values, mismatched priceCurrency, or stale compare_at_price fields collide, AI engines trigger a 'trust none' fallback and skip your product.",
            "4-step fix: (1) Search Page Source for \"@type\": \"Product\" and disable redundant wrappers in review/SEO apps; (2) Upgrade multi-option SKUs to ProductGroup + hasVariant with exact sku, gtin, and stock; (3) Sync Offer.priceCurrency dynamically with Shopify Markets and clear expired compare_at_price values; (4) Verify raw HTML with curl and test constrained prompts in ChatGPT/Perplexity.",
          ],
    },
    {
      id: "dark-ai-attribution",
      tag: zh ? "行业数据 · 5 倍归因黑洞" : "Data · 5x Dark AI Attribution",
      title: zh
        ? "5 倍归因黑洞与 Agentic Storefronts：2026 Shopify 如何测准高转化 AI 订单？"
        : "The 5x Dark AI Attribution Blind Spot & Agentic Storefronts on Shopify",
      readTime: zh ? "阅读约 5 分钟" : "5 min read",
      image: "/guide/price-guard.jpg",
      imageCaption: "",
      paragraphs: zh
        ? [
            "Adobe 2026 数据显示，AI 流量转化率已反超非 AI 流量 42%–72%，单次访问营收（RPV）高出 37%–103%。Shopify 官方数据也表明，AI 引荐买家转化率比传统自然搜索高 64%–80%，其中通过结构化 Shopify Catalog 引流而来的订单转化率是纯抓爬网页的 2 倍。",
            "为什么后台看着占比只有 0.11%–0.2%？因为仅靠 Referrer 统计会低估高达 5 倍的 ChatGPT 真实驱动力——大量用户在桌面 App 内跳转被清空 Referrer、复制链接到微信/短信成交，或在 AI 里选完品后再去 Google 搜品牌词下单。",
            "实操建议：① 在 Shopify Analytics 中按 Referrer site 过滤 chatgpt.com、perplexity.ai、claude.ai；② 在 Thank-you 页部署 5–6 个选项的极简后置归因问卷关联订单金额；③ 检查 Sales channels > Agentic 同步状态与 /policies 端点；④ 审计 robots.txt.liquid 确认未误封 OAI-SearchBot、PerplexityBot 与 ClaudeBot。",
          ]
        : [
            "Adobe 2026 data shows AI referral conversion rates now exceed non-AI traffic by 42%–72%, with 37%–103% higher revenue per visit. Shopify data confirms AI-referred shoppers convert 64%–80% higher than organic search—and structured Catalog referrals convert at 2x the rate of scraped pages.",
            "Why do dashboards only show 0.11%–0.2%? Referrer-only tracking undercounts ChatGPT's real influence by up to 5x due to app-to-browser stripping, dark-social link sharing, and post-AI branded searches.",
            "Action plan: (1) Track Referrer site for chatgpt.com, perplexity.ai, and claude.ai in Shopify Analytics; (2) Add a 5-option post-purchase survey on your thank-you page; (3) Audit Sales channels > Agentic sync status and /policies/* endpoints; (4) Ensure robots.txt.liquid never blocks OAI-SearchBot, PerplexityBot, or ClaudeBot.",
          ],
    },
    {
      id: "llms-txt-empirical",
      tag: zh ? "技术基建 · llms.txt 实战" : "Technical · llms.txt & agents.md",
      title: zh
        ? "Shopify 店铺的 llms.txt 到底有没有用？2026 实证数据与原生配置指南"
        : "Does llms.txt Actually Work for Shopify? 2026 Data & Native Setup Guide",
      readTime: zh ? "阅读约 6 分钟" : "6 min read",
      image: "/guide/scorecard-demo.jpg",
      imageCaption: "",
      paragraphs: zh
        ? [
            "SE Ranking 对近 300,000 个域名的分析显示，全网有效 llms.txt 部署率仅 10.13%，且与 AI 引用率无显著正相关；Ahrefs 对 137,210 个域名的日志研究也指出，97% 的 llms.txt 在观测期内收到零请求，全网更有 50%–63% 返回 200 OK 的 /llms.txt 实际是软 404 或首页 HTML 重定向。",
            "尽管如此，Shopify 已原生接管 /llms.txt、/llms-full.txt 与 /agents.md 路由，并默认输出店铺目录检索说明、Universal Commerce Protocol (/.well-known/ucp) 及服务端 MCP 接口 (/api/ucp/mcp)。一份干净的 Markdown 索引能以零成本降低轻量级采购 Agent 解析 HTML DOM 的 Token 消耗。",
            "2026 正确配置实操：在 Themes > Edit code > Templates 下新建 agents.md.liquid，第一行必须写 {% layout none %} 彻底剥离 HTML 壳；注意该模板运行在受限 Liquid 上下文中，{{ shop }}、{{ products }} 均不可用，必须使用 {{ agents.store_name }}、{{ agents.ucp_discovery_url }}、{{ agents.mcp_endpoint_url }} 与 {{ agents.sitemap_url }}，正文仅保留一句话品牌定位、3–5 个热销系列 URL 及退换货/运费政策链接。",
          ]
        : [
            "SE Ranking's 300,000-domain study found valid llms.txt adoption sits at just 10.13% with no measurable correlation to AI citation visibility. Ahrefs' 137,210-domain server-log study similarly showed 97% of published llms.txt files received zero requests, and 50%–63% of /llms.txt URLs returning 200 OK are actually soft 404s or HTML redirects.",
            "Still, Shopify natively serves /llms.txt, /llms-full.txt, and /agents.md alongside Universal Commerce Protocol (/.well-known/ucp) and MCP endpoints (/api/ucp/mcp)—acting as zero-cost insurance so shopping agents don't have to parse bloated HTML DOM trees.",
            "How to implement it properly: Create templates/agents.md.liquid in Shopify Theme Editor with {% layout none %} on line one. Because it runs in a restricted Liquid context, global objects like shop and products are unavailable—use {{ agents.store_name }}, {{ agents.ucp_discovery_url }}, {{ agents.mcp_endpoint_url }}, and {{ agents.sitemap_url }}, keeping the Markdown concise with 3–5 priority collections and policy URLs.",
          ],
    },
    {
      id: "robots-txt-crawlers",
      tag: zh ? "爬虫治理 · robots.txt" : "Crawl Governance · robots.txt",
      title: zh
        ? "GPTBot、OAI-SearchBot、PerplexityBot 到底封谁放谁？Shopify 防误杀指南"
        : "GPTBot vs. OAI-SearchBot vs. PerplexityBot: Controlling AI Crawlers on Shopify",
      readTime: zh ? "阅读约 6 分钟" : "6 min read",
      image: "/guide/price-guard.jpg",
      imageCaption: "",
      paragraphs: zh
        ? [
            "Cloudflare Radar 数据显示，全球 HTML 请求中约 60% 来自自动化机器人；已验证机器人中 AI 搜索索引爬虫（~19%）已与 AI 训练爬虫（~18%）分庭抗礼。训练爬虫（如部分批量抓取高达 1,400+ 次请求才换回 1 次引流）与实时购物代理（ChatGPT-User、Claude-User）的商业回报完全不同。",
            "Shopify 默认并未屏蔽任何主流 AI 爬虫。建议采用精准分流策略：强烈放行实时搜索与引用爬虫（OAI-SearchBot、ChatGPT-User、PerplexityBot、Perplexity-User、Claude-SearchBot、Claude-User）；按需在 robots.txt.liquid 中屏蔽纯训练爬虫（GPTBot、ClaudeBot、Google-Extended、CCBot）。",
            "最隐蔽的陷阱在于：即使你的 robots.txt 放行了 AI 爬虫，自 Cloudflare 2025 年 7 月推行默认拦截 AI 策略以来，前置 WAF 或安全插件可能在边缘层直接返回 403 Forbidden。建议定期用 curl -sS -o /dev/null -w \"%{http_code}\\n\" -A \"OAI-SearchBot/1.0\" https://你的域名/ 检查，确保返回 200 而非 403。",
          ]
        : [
            "Cloudflare Radar telemetry shows automated bots generate ~60% of HTML requests globally, with AI search/indexing crawlers (~19%) now rivaling AI training scrapers (~18%). Bulk training bots average 1,400+ requests per referral, whereas live retrieval agents (ChatGPT-User, Claude-User) serve active shoppers.",
            "Shopify allows all major AI bots by default. Split your policy in robots.txt.liquid: explicitly Allow search & live-retrieval bots (OAI-SearchBot, ChatGPT-User, PerplexityBot, Claude-SearchBot, Claude-User), and optionally Disallow pure training scrapers (GPTBot, ClaudeBot, Google-Extended, CCBot).",
            "Watch out for silent edge blocking: since Cloudflare's July 2025 default AI-blocking shift, custom WAF rules or security apps often return 403 Forbidden before requests even reach Shopify. Verify with curl -A \"OAI-SearchBot/1.0\" to confirm HTTP 200.",
          ],
    },
    {
      id: "off-site-authority",
      tag: zh ? "站外共识 · Earned Media" : "Off-Site GEO · Earned Media",
      title: zh
        ? "别只卷官网详情页：如何用 Reddit、测评榜单与权威媒体让 ChatGPT 主动推荐你"
        : "Beyond Your Storefront: Building Off-Site Authority (Reddit, Listicles & PR)",
      readTime: zh ? "阅读约 6 分钟" : "6 min read",
      image: "/guide/scorecard-demo.jpg",
      imageCaption: "",
      paragraphs: zh
        ? [
            "Muck Rack 对数千万条 AI 回答的研究显示，84%–85.5% 的跨模型引用来自第三方赢得媒体（Earned Media），付费软广仅占 0.3%；AirOps 同样指出高达 85% 的品牌提及源自官网之外的第三方网页。不同引擎偏好也不同：Profound 数据显示 Reddit 在 Perplexity 高频信任域名池中占 24.6%–46.7%（Google AI Overviews 占 18%–21%），而 ChatGPT 更依赖高权威媒体与近期更新过的（79%+）“Best X for Y”对比榜单。",
            "尽管 AI 引流目前仅占独立站总会话的 0.1%–1.5%，但访客转化率比传统自然搜索高 31%–64%，AOV 高 14%–18%；且大量买家在 AI 和 Reddit 选定 3–5 个备选品牌后直接搜品牌词回站结账。",
            "3 步实战打法：① 在垂类 Subreddit（如 r/BuyItForLife）沉淀真实耐用度与对比语料，用官方账号真诚解答材质售后；② 攻占 ChatGPT/Perplexity 提问排名前 10 的测评榜单，并推动合作媒体每 90 天内更新一次参数；③ 在 Shopify 分类页顶部加入 500–800 字导购指南与 40–60 词“引用胶囊（Citation Capsules）”打通站内外事实闭环。",
          ]
        : [
            "Muck Rack's analysis of tens of millions of AI responses found 84%–85.5% of citations come from earned/third-party media (paid advertorials are just 0.3%), and AirOps confirms 85% of brand mentions happen off-site. Profound data shows Reddit accounts for 24.6%–46.7% of Perplexity's top-cited domains, while ChatGPT relies heavily on journalism and fresh 'Best X for Y' listicles (79%+ recently updated).",
            "AI referrals represent 0.1%–1.5% of sessions today, yet convert 31%–64% higher with 14%–18% higher AOV—while driving branded search via the 'out-of-channel shortlist' effect.",
            "3-step playbook: (1) Build authentic comparative context in niche subreddits like r/BuyItForLife via official brand replies; (2) Pitch product seeding and affiliate partnerships to the exact 'best lists' ChatGPT cites (prioritizing 90-day recency); (3) Add 40–60 word self-contained 'Citation Capsules' on key Shopify collection pages to close the on-site fact loop.",
          ],
    },
  ];

  const current = articles[activeArticle];

  return (
    <div style={{ fontFamily: "Inter, system-ui, -apple-system, sans-serif", background: "linear-gradient(180deg, #F8FAFC 0%, #FFFFFF 360px)", minHeight: "100vh", color: "#0F172A", padding: "28px 20px 80px" }}>
      <style>{`
        .rp-guide-shell { display: grid; grid-template-columns: 300px 1fr; gap: 28px; align-items: start; }
        .rp-guide-nav { position: sticky; top: 24px; display: grid; gap: 10px; }
        .rp-guide-tab { text-align: left; padding: 14px 16px; border-radius: 14px; border: 1px solid #E2E8F0; background: #FFFFFF; cursor: pointer; transition: all .15s ease; }
        .rp-guide-tab:hover { border-color: #CBD5E1; transform: translateY(-1px); box-shadow: 0 6px 16px rgba(15,23,42,0.04); }
        .rp-guide-tab[data-active="true"] { border: 2px solid #5040BC; background: #F5F3FF; box-shadow: 0 8px 20px rgba(80,64,188,0.08); }
        @media (max-width: 860px) { .rp-guide-shell { grid-template-columns: 1fr; } .rp-guide-nav { position: static; } }
      `}</style>
      <div style={{ maxWidth: 1120, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 28, paddingBottom: 18, borderBottom: "1px solid #E2E8F0" }}>
          <Link to="/" style={{ fontWeight: 900, fontSize: 18, color: "#0F172A", textDecoration: "none", display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, background: "#5040BC", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 14 }}>R</span>
            RankPulse
          </Link>
          <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <Link to="/" style={{ fontSize: 13, fontWeight: 600, color: "#475569", textDecoration: "none" }}>{zh ? "首页" : "Home"}</Link>
            <Link to="/cases" style={{ fontSize: 13, fontWeight: 600, color: "#475569", textDecoration: "none" }}>{zh ? "真实案例" : "Case Studies"}</Link>
            <Link to="/sample-report" style={{ fontSize: 13, fontWeight: 600, color: "#475569", textDecoration: "none" }}>{zh ? "示例报告" : "Sample Report"}</Link>
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as LandingLang)} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 700, fontSize: 12 }}>
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
            <Link to="/check?mode=price" style={{ padding: "8px 16px", borderRadius: 9, background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {zh ? "免费检测 →" : "Free Check →"}
            </Link>
          </div>
        </header>

        <div className="rp-guide-shell">
          {/* Left Sticky Sidebar */}
          <aside className="rp-guide-nav">
            <div style={{ fontSize: 11, fontWeight: 800, color: "#64748B", textTransform: "uppercase", letterSpacing: "0.06em", paddingLeft: 4 }}>
              {zh ? "AI 搜索实战学院 · 8 篇深度指南" : "AI Search Academy · 8 Guides"}
            </div>
            {articles.map((art, idx) => (
              <button
                key={art.id}
                type="button"
                className="rp-guide-tab"
                data-active={activeArticle === idx}
                onClick={() => setActiveArticle(idx)}
              >
                <div style={{ fontSize: 11, fontWeight: 800, color: "#5040BC", marginBottom: 4 }}>{art.tag}</div>
                <div style={{ fontSize: 13.5, fontWeight: 800, color: "#0F172A", lineHeight: 1.4 }}>{art.title}</div>
                <div style={{ fontSize: 11, color: "#64748B", marginTop: 6 }}>{art.readTime}</div>
              </button>
            ))}
          </aside>

          {/* Right Reading Area */}
          <div>

        {/* Full Article Body */}
        <article style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 20, padding: "32px 30px", boxShadow: "0 12px 32px rgba(15,23,42,0.05)", marginBottom: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 700, color: "#64748B", marginBottom: 8 }}>
            {current.tag} · {current.readTime}
          </div>
          <h1 style={{ margin: "0 0 20px", fontSize: 28, fontWeight: 900, lineHeight: 1.25, color: "#0F172A" }}>
            {current.title}
          </h1>

          {/* Custom Diagram matching each article */}
          <div style={{ marginBottom: 22, borderRadius: 14, background: "#0F172A", padding: "18px 20px", color: "#FFFFFF" }}>
            {activeArticle === 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 12 }}>
                <div style={{ background: "rgba(239,68,68,0.14)", border: "1px solid rgba(239,68,68,0.35)", borderRadius: 10, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#FCA5A5" }}>{zh ? "❌ 常见盲区" : "❌ Common Blind Spot"}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{zh ? "JS 隐藏价格 + 多套 JSON-LD 冲突 → AI 猜旧博客价格" : "JS-hidden price + conflicting JSON-LD → AI guesses stale blog price"}</div>
                </div>
                <div style={{ fontSize: 20, fontWeight: 900, color: "#34D399" }}>→</div>
                <div style={{ background: "rgba(16,185,129,0.14)", border: "1px solid rgba(16,185,129,0.35)", borderRadius: 10, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#6EE7B7" }}>{zh ? "✓ RankPulse 修复后" : "✓ After RankPulse Fix"}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{zh ? "服务端实时 HTML + 单一 Offer Schema → AI 准确报价" : "Server-rendered HTML + single Offer Schema → AI quotes live price"}</div>
                </div>
              </div>
            )}
            {activeArticle === 1 && (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 10 }}>
                {[
                  zh ? "1. 首屏纯文本定位" : "1. Plain-Text Intro",
                  zh ? "2. No-JS 实时价格" : "2. No-JS Live Price",
                  zh ? "3. HTML 规格表" : "3. HTML Spec Table",
                  zh ? "4. /policies 政策端点" : "4. Clean /policies",
                ].map((label) => (
                  <div key={label} style={{ background: "rgba(255,255,255,0.08)", border: "1px solid rgba(255,255,255,0.16)", borderRadius: 8, padding: "10px 12px", fontSize: 12, fontWeight: 700, color: "#E2E8F0", textAlign: "center" }}>
                    {label}
                  </div>
                ))}
              </div>
            )}
            {activeArticle === 2 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", alignItems: "center", gap: 12 }}>
                <div style={{ background: "rgba(245,158,11,0.14)", border: "1px solid rgba(245,158,11,0.35)", borderRadius: 10, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#FCD34D" }}>{zh ? "⚠️ 归因丢失原因" : "⚠️ Why GA4 Shows Direct"}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{zh ? "Buy it now 跳过 /cart · Consent 弹窗拦截" : "Buy it now skips /cart · Consent banner blocks script"}</div>
                </div>
                <div style={{ fontSize: 20, fontWeight: 900, color: "#34D399" }}>→</div>
                <div style={{ background: "rgba(16,185,129,0.14)", border: "1px solid rgba(16,185,129,0.35)", borderRadius: 10, padding: "12px 14px" }}>
                  <div style={{ fontSize: 11, fontWeight: 800, color: "#6EE7B7" }}>{zh ? "✓ 排查基线" : "✓ Baseline Check"}</div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 4 }}>{zh ? "对照 Shopify Order Conversion Summary 定位脚本断层" : "Cross-check Shopify Order Conversion Summary"}</div>
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "grid", gap: 16, fontSize: 15, lineHeight: 1.75, color: "#334155" }}>
            {current.paragraphs.map((p, idx) => (
              <p key={idx} style={{ margin: 0 }}>{p}</p>
            ))}
          </div>
        </article>

        <div style={{ textAlign: "center", background: "#0F172A", color: "#FFFFFF", borderRadius: 16, padding: 30 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 900 }}>{zh ? "15 秒测出你的店铺是否存在上述问题" : "Audit your store for these exact issues in 15s"}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "#CBD5E1" }}>
            {zh ? "免费检测支持单次实时排查；安装 Shopify App 可一键同步修复并开启每周自动告警。" : "Free check runs a live 1-time audit. Install the Shopify App for 1-click fixes & weekly monitoring."}
          </p>
          <Link to="/check?mode=price" style={{ display: "inline-block", padding: "12px 24px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, textDecoration: "none" }}>
            {zh ? "开始免费检测 →" : "Run Free AI Audit →"}
          </Link>
        </div>
          </div>
        </div>
      </div>
    </div>
  );
}
