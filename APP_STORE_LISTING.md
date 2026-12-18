# RankPulse Shopify App Store listing draft

## 1. Basic Info（基础信息）

* **App name** (<= 30 chars):
  `RankPulse: AI SEO & GEO`
* **App card subtitle** (<= 62 chars):
  `Check AI price quotes against your Shopify catalog`
* **App URL**:
  `https://rankpulse-geo-585472031705.europe-west1.run.app`
* **Privacy policy URL**:
  `https://rankpulse-geo-585472031705.europe-west1.run.app/privacy`
* **Category**:
  - Primary: `Marketing and conversion` -> `SEO`

---

## 2. Search Terms / Keywords（核心搜索词，按顺序填）

1. `AI SEO`
2. `GEO`
3. `ChatGPT shopping`
4. `AI product photography`
5. `JSON-LD schema`

---

## 3. App Introduction（一句话简介，<= 100 chars）

`Compare AI quotes with Shopify prices, review sources and update product structured data.`

---

## 4. App details

Check what an AI shopping answer says about a product. Pick a variant and market, compare the quoted price and currency with Shopify, and inspect the cited pages when available.

Review missing product details, generate FAQs and publish structured data through a theme app embed. Run the same check again to see whether the answer changed. Results vary by query and source. Updating a product cannot guarantee a change in an external answer.

## 5. Feature highlights

- Review price differences for selected products, variants and markets.
- Find incomplete product details and add JSON-LD to product pages.
- Compare past answers for the same keyword, brand and AI engine.
- Track AI referrals and optionally review tagged orders in aggregate.
- Generate product images and review them before publishing.

## 6. Pricing reference for the submission team

Check the live Shopify pricing configuration before publishing. Monthly prices are in USD.
History is the number of recent rank checks shown across the store.

| Plan | Monthly price | Product optimizations | AI queries | Image credits | History |
| --- | ---: | ---: | ---: | ---: | ---: |
| Free | $0 | 5 | 5 | 4 | 3 |
| Starter | $19 | 200 | 50 | 60 | 25 |
| Pro | $49 | 999,999 | 300 | 200 | 200 |
| Scale | $99 | 999,999 | 1,000 | 500 | 500 |

Auto-Pilot is available on Pro and Scale. Optional image credit packs cost $9 for 40 credits or $19 for 120 credits.

## 7. Demo storyboard

| Time | Screen | Voiceover |
| --- | --- | --- |
| 0–6 s | Open AI Shopping Monitor and select a product | What price does an AI answer show for this product? |
| 6–14 s | Show a completed check and its sources | Compare the quote with Shopify and review the source. |
| 14–23 s | Show the product audit and schema score | Find missing product details and publish structured data. |
| 23–30 s | Show a repeat check and history | Repeat the same check and see what changed. |

## 8. Reviewer instructions

1. Open RankPulse in Shopify Admin with a test product that has a price and a published product page. Review the dashboard audit. It covers up to 50 products per page.
2. Optimize a test product. In the theme editor, enable AI Search GEO Schema under App embeds and save. Inspect the product page source for JSON-LD. The score reflects product data completeness.
3. In AI Shopping Monitor, select a product and run a price check. If evidence is insufficient, the check may be inconclusive. Repeat a rank query using the same keyword, brand and engine to see the trend.
4. GA4 events and cart source tags are optional theme settings. Referral tracking checks Shopify analytics permission. The separate order report requires optional `read_orders` access. Decline it to continue using product audits. An empty report is expected without tagged orders.
5. Open Plans & Billing to compare allowances. A paid plan is optional for the initial audit. The public checker and agency portal are separate tools and are not required for these steps.
6. Weekly email and immediate price alerts are independent opt-ins. Uninstalling stops app jobs and subscriptions to these emails when the uninstall webhook is processed.
