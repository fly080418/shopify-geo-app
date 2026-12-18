# RankPulse Shopify App Store listing (ASO v2)

## 1. Basic Info（基础信息）

* **App name** (<= 30 chars):
  `RankPulse: ChatGPT SEO & GEO` (28 chars)
* **App card subtitle** (<= 62 chars):
  `Get recommended by ChatGPT & Perplexity — fix product data` (59 chars)
* **App URL**:
  `https://rankpulse-geo-585472031705.europe-west1.run.app`（上线自定义域名后改为自定义域名）
* **Privacy policy URL**:
  `https://rankpulse-geo-585472031705.europe-west1.run.app/privacy`
* **Category**:
  - Primary: `Marketing and conversion` -> `SEO`
* **Languages**: English（主 listing）+ 见 §9 本地化草稿

---

## 2. Search Terms / Keywords（按买家搜索意图排序）

1. `AI SEO`
2. `ChatGPT`
3. `GEO`
4. `AI visibility`
5. `Perplexity`
6. `JSON-LD schema`
7. `AI product photography`

> 说明：`AI SEO`、`GEO`、`ChatGPT shopping` 是品类词，`ChatGPT` / `AI visibility` / `Perplexity` 是需求词（竞品 Alignment / Arenza / Verity Score 均以 “recommended by ChatGPT” 为首要卖点）。价格错误作为差异化卖点保留在详情与截图中，不占标题首位。

---

## 3. App Introduction（一句话简介，<= 100 chars）

`Check if ChatGPT & Perplexity recommend your store, catch wrong AI prices and fix product data.` (96 chars)

---

## 4. App details

Shoppers now ask ChatGPT, Perplexity and Google AI what to buy before they visit your store. RankPulse shows you what those answers say about your Shopify products — and fixes the product data that keeps you out.

- **See if AI recommends you**: run a live buyer question and see your position, the brands named instead of you, and the pages the AI cited.
- **Catch wrong AI prices**: compare the price and currency quoted in an AI answer with your live Shopify product and market price. Every alert keeps the raw answer, cited sources and your verified price as evidence; alerts close only after a same-engine re-audit.
- **Fix product data in one click**: publish verified Product + Offer + FAQPage JSON-LD and buyer FAQs through a theme app embed, so AI crawlers can read prices, variants and details without JavaScript.
- **Track what changes**: repeat the same check over time, get optional email alerts for price errors, and see AI referral traffic and crawler hits.
- **Image Studio**: generate product images with Seedream 5.5 while keeping the original product shape, then review before publishing.

Try the free checker at `/check` — no login required. Results vary by query, engine and cited sources; updating a product cannot guarantee a change in an external answer.

---

## 5. Feature highlights

- See whether ChatGPT, Perplexity and Google AI mention your store for real buyer questions.
- Compare AI-quoted prices and currencies with live Shopify product/market prices, with evidence and sources.
- Review missing product details, generate FAQs and publish Product / Offer / FAQPage JSON-LD.
- Re-run the same check to verify what changed; track position history over time.
- Track AI crawler hits and AI-referred page events (GA4 events optional).
- Generate product images (1K / 2K) with shape lock and review before syncing to Shopify.

---

## 6. Screenshots & demo video（首 3 张决定转化）

1. **“Is ChatGPT recommending you — or your competitor?”** — live answer, your position pill, Top 5 brands recommended instead.
2. **“What AI quoted vs. your real price”** — price/currency mismatch alert with sources and verified Shopify price.
3. **“Fix it in one click”** — product audit score, missing signals, one-click JSON-LD + FAQ publish.
4. **“Verify it worked”** — re-audit history / rank trend chart.
5. **“Built for your whole catalog”** — AI visibility, Price Guard, Image Studio overview.
6. **Free checker** — `/check` result showing Top 5 competitors and AI-Readiness score.

每条字幕控制在一句话内，带数字或结果（如 “+ position”, “wrong $ / €”, “1-click JSON-LD”）。Demo video 沿用 §8 但把前 10 秒改为“AI 推荐了竞争对手”开场：

| Time | Screen | Voiceover |
| --- | --- | --- |
| 0–6 s | Free checker: enter store + buyer question | Ask AI what to buy for your product category. |
| 6–14 s | Live answer + Top 5 competitors + rank pill | See whether you are named — and who is recommended instead. |
| 14–20 s | Price check with AI quote vs Shopify price | Catch answers that quote the wrong price or currency, with sources. |
| 20–27 s | Product audit + 1-click schema fix | Publish the product data AI crawlers need. |
| 27–30 s | Repeat check + history | Run the same check again and see what changed. |

---

## 7. Pricing reference for the submission team

Check the live Shopify pricing configuration before publishing. Monthly prices are in USD.
History is the number of recent rank checks shown across the store.

| Plan | Monthly price | Product optimizations | AI queries | Image credits | History |
| --- | ---: | ---: | ---: | ---: | ---: |
| Free | $0 | 5 | 5 | 4 | 3 |
| Starter | $19 | 200 | 50 | 60 | 25 |
| Pro | $49 | 999,999 | 300 | 200 | 200 |
| Scale | $99 | 999,999 | 1,000 | 500 | 500 |

Auto-Pilot is available on Pro and Scale. Optional image credit packs cost $9 for 40 credits or $19 for 120 credits.

**Pricing experiments to run after first 20 installs**（每次只测一个变量）:
- 免费额度改为“全店体检不限次 + 少量实时 AI 查询”：降低第一次价值感知门槛，把成本留在输入 token 侧；
- 7 天试用或 $1 入门档（对标 Alignment 的 $1 Trial）测安装转化；
- 年付折扣 / 代理商阶梯（$99 / $199 / $299 已存在）在 listing 中露出。

---

## 8. Reviewer instructions

1. Open RankPulse in Shopify Admin with a test product that has a price and a published product page. Review the dashboard audit. It covers up to 50 products per page.
2. Optimize a test product. In the theme editor, enable AI Search GEO Schema under App embeds and save. Inspect the product page source for JSON-LD. The score reflects product data completeness.
3. In AI Shopping Monitor, select a product and run a price check. If evidence is insufficient, the check may be inconclusive. Repeat a rank query using the same keyword, brand and engine to see the trend.
4. GA4 events and cart source tags are optional theme settings. Referral tracking checks Shopify analytics permission. The separate order report requires optional `read_orders` access. Decline it to continue using product audits. An empty report is expected without tagged orders.
5. Open Plans & Billing to compare allowances. A paid plan is optional for the initial audit. The public checker (`/check`) and agency portal (`/agency`) are separate tools and are not required for these steps.
6. Weekly email and immediate price alerts are independent opt-ins. Uninstalling stops app jobs and subscriptions to these emails when the uninstall webhook is processed.

---

## 9. Localization drafts（Shopify 多语言 listing）

每个语言单独填 title / subtitle / introduction（Shopify 会按商家语言展示，能吃到本地搜索流量）。上线前请让母语者过一遍。

### 简体中文 (zh-CN)
- Title: `RankPulse：ChatGPT SEO 与 GEO` (<=30)
- Subtitle: `让 ChatGPT、Perplexity 与 Google AI 推荐你的商品` (<=62)
- Introduction: `检测 AI 回答是否推荐你的店铺，发现错误报价与币种，并一键修复商品结构化数据。`

### Deutsch (de)
- Title: `RankPulse: ChatGPT SEO & GEO`（30 内）
- Subtitle: `Bei ChatGPT & Perplexity empfohlen werden – Produktdaten fixen` (61)
- Introduction: `Prüfen, ob ChatGPT & Perplexity deinen Shop empfehlen, falsche KI-Preise erkennen und Produktdaten korrigieren.` (108 → 缩短：`Prüfen, ob ChatGPT & Perplexity deinen Shop empfehlen, falsche KI-Preise erkennen und Daten fixen.` 96)

### Français (fr)
- Title: `RankPulse : SEO & GEO pour ChatGPT`
- Subtitle: `Être recommandé par ChatGPT & Perplexity — corriger vos données produit` (73 超 → `Recommandé par ChatGPT & Perplexity : corrigez vos données produit` 68 超 → `Être recommandé par ChatGPT & Perplexity — données produit` 60)
- Introduction: `Voyez si ChatGPT et Perplexity recommandent votre boutique, repérez les faux prix IA et corrigez vos données produit.` (109 → `Repérez les faux prix IA et faites recommander votre boutique par ChatGPT & Perplexity.` 87)

### Español (es)
- Title: `RankPulse: SEO y GEO para ChatGPT`
- Subtitle: `Que ChatGPT y Perplexity te recomienden: corrige tus datos` (58)
- Introduction: `Comprueba si ChatGPT y Perplexity recomiendan tu tienda, detecta precios erróneos de IA y corrige tus datos.` (105 → `Comprueba si ChatGPT te recomienda, detecta precios erróneos de IA y corrige tus datos.` 86)

### Italiano (it)
- Title: `RankPulse: SEO e GEO per ChatGPT`
- Subtitle: `Fatti consigliare da ChatGPT e Perplexity: correggi i dati prodotto` (66 超 → `Fatti consigliare da ChatGPT e Perplexity: sistema i dati prodotto` 62 临界 → `Fatti consigliare da ChatGPT: correggi i dati prodotto` 51)
- Introduction: `Scopri se ChatGPT e Perplexity consigliano il tuo store, rileva prezzi IA sbagliati e correggi i dati prodotto.` (106 → `Scopri se ChatGPT ti consiglia, trova prezzi IA sbagliati e correggi i dati prodotto.` 86)

### 日本語 (ja)
- Title: `RankPulse：ChatGPT SEO・GEO`
- Subtitle: `ChatGPT・Perplexity に推薦される商品データ最適化アプリ` (<=62)
- Introduction: `AI検索が自店を推薦しているか確認し、誤った価格表示を検出。商品データを一括修正します。` (<=100)

> 上线前统一检查 Shopify App Store 字符限制（标题 <=30、副标题 <=62、简介 <=100）。

---

## 10. 上线前后必做清单（非 listing 字段）

- [ ] 换取自定义域名（不要把 `*.run.app` 作为对外主链接；邮件已用 `rankpulsegeo.com`）。
- [ ] 配置 `SHOPIFY_APP_REVIEW_URL`（应用到 `apps.shopify.com/<handle>/reviews`），启用优化完成后的站内评价引导。
- [ ] 申请 / 核对 **Built for Shopify** 各项要求（最新 App Bridge、性能、无多余权限、内嵌体验）。
- [ ] 前 20 条真实评价：价值达成后站内引导 + 14 天后邮件跟进；逐条回复评价。
- [ ] 提交 6 张带卖点字幕的截图 + 30 秒 demo（按 §6 脚本），首 3 张为“推荐/价格错误/一键修复”。
- [ ] 上线后每周看三项：impression → install 转化率、install → 首次检查转化率、评价数/评分。
