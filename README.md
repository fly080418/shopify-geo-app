# RankPulse: AI SEO & GEO (Price Error Guard)

**RankPulse** is a Shopify Embedded App & Agency SaaS built to **detect, fix, and verify AI shopping hallucinations** (wrong prices, mismatched currencies, missing structured signals) across live web-grounded AI engines: **Perplexity Sonar, ChatGPT Search (OpenAI Search Preview), Gemini with Google Search grounding, Claude with web search** (the latter two via OpenRouter's `:online` variant), and **Google AI Overview** (real AI Overview block via SerpApi). Microsoft Copilot and the ChatGPT shopping carousel have no public query API and are intentionally not claimed as covered.

---

## Core Capabilities

### 1. 🛡 Price Error Guard (Primary Entry)
- **Blind Live Price & Currency Audits** (`app/routes/app.citation.tsx`, `app/services/llm-optimizer.server.ts`):
  - Queries live web-connected AI search engines (**Perplexity Sonar** / **ChatGPT Search** / **Gemini + Google Search** / **Claude + web search** via OpenRouter, or **Google AI Overview** via SerpApi) **without leaking Shopify prices** in the prompt.
  - Runs deterministic backend comparison on both numeric price and ISO currency, accurately classifying results into:
    - `PASS` (verified price & currency match)
    - `PRICE_MISMATCH` (AI quotes wrong amount)
    - `CURRENCY_MISMATCH` (same number, wrong currency, e.g. `20 EUR` vs `20 USD`)
    - `CURRENCY_AMBIGUOUS` (ambiguous symbol like `$` or `¥` without explicit ISO code)
    - `PRICE_NOT_FOUND` (no price in this answer)
    - INCONCLUSIVE (uncertain source, multiple prices, or a variant range)
  - Displays verifiable **Raw AI Answer** & **Source Citations** (clickable domains) and persists evidence in `HallucinationAlert`.
- **1-Click Grounded Fix + Verified Re-Audit Closure**:
  - Writes verified `Product + Offer / AggregateOffer + FAQPage + ImageObject` JSON-LD into secure **App-Owned Metafields** (`$app:geo`).
  - Applying a fix never prematurely marks an alert as resolved; alerts auto-close (`fixed: true`) only after a same-engine live re-audit confirms the discrepancy is resolved.
- **High-Ticket Batch Scanner**: Checks up to three products with the highest starting prices among the first 100 products. Only selected products consume queries.

### 2. 🔍 Live AI Visibility Observations & Competitor Gap Analysis
- **Top 10 Live Observation**: Runs real-time web queries for target buyer prompts, detects your store's exact position (`#1–#10`) using word-boundary/domain matching, displays Top 5 competing brands, and tracks historical rank trends (`RankHistory` + SVG trend chart).
- **Shopify Spring '26 Agentic UCP Probe**: Checks and parses `/.well-known/ucp` manifest readiness.

### 3. ⚡ Storefront GEO Execution & Theme App Extensions
- **App-Owned Metafields (`$app:geo`)**: Declared in `shopify.app.toml` (`schema_json_ld` & `faqs_json`, `merchant_read`), preventing unauthorized tampering by other apps or staff.
- **Storefront JSON-LD & FAQ Accordion** (`extensions/geo-schema-embed/`):
  - Safely serializes JSON metafields (`| json | replace: '</', '<\/'`) and escapes FAQ HTML (`| escape`) to prevent XSS.
  - Real-time `products/update` webhook rebuilds structured `Offer` / `AggregateOffer` (accurate `InStock`/`OutOfStock` & `minVariantPrice`/`maxVariantPrice`) and flags `priceStale` when prices change so merchants know to refresh AI summaries.
  - `products/create` webhook supports Auto-Pilot with idempotency protection.
- **Agent discovery file (`/agents.md`)**: Since May 2026 Shopify serves `/agents.md` natively on every store and `/llms.txt` / `/llms-full.txt` mirror it, so `/check` audits `/agents.md` instead of `/llms.txt`. Custom agent-facing content can still be hosted through the HMAC-verified App Proxy (`/apps/geo/...`, `app/routes/proxy.llms.tsx`), which also records AI crawler hits.

### 4. 🎨 AI Image Studio (Powered by Seedream 5.5)
- **Shape-Locked 1K / 2K Product Visuals** (`app/routes/app.studio.tsx`, `app/services/image-studio.server.ts`):
  - 4 curated commercial templates + AI category visual strategy analysis.
  - Strict shape-preservation guardrails keep original product geometry, logos, and proportions intact.
  - Credit system (`1K = 1 credit`, `2K = 2 credits`) + non-expiring add-on packs (`Lite $9 / 40 credits`, `Value $19 / 120 credits`) with strict Shopify `AppPurchaseOneTime` verification (`status`, `test`, `price.amount`) and `ProcessedCharge` replay protection.
  - Syncs generated visuals to Shopify CDN and updates `Product JSON-LD ImageObject`.

### 5. 🚀 Public Lead-Gen Checker & Shareable Scorecards
- **Free Live Checker (`/check`)** (`app/routes/check.tsx`):
  - No login required. Visitors enter a store domain + buyer query to run a live Perplexity Top 10 observation (displaying Top 5 leaders, citations, and raw response payload).
  - Email waitlist gate unlocks a tailored fix checklist and captures leads in `WaitlistLead` (with GDPR consent & 12-month TTL cleanup).
  - Protected by Postgres-backed atomic per-IP hourly rate limits (daily-salted SHA-256 IP hashes, no plaintext IPs stored) and global daily budget caps (`PublicCheckDay`).
- **Shareable Scorecard (`/report/:id`)** (`app/routes/report.$id.tsx`, `app/routes/og-image.tsx`):
  - Persistent shareable scorecard with static PNG OpenGraph cover (`/og-image`), 1-click sharing to **X / LinkedIn / Reddit / Copy Link**, `noindex, nofollow` protection, and 90-day TTL cleanup.

### 6. 🏢 Multi-Store Agency White-Label Portal (`/agency`)
- **Built for Shopify Agencies (`$99 / $199 / $299` tiers)** (`app/routes/agency.tsx`):
  - Manage multiple client Shopify stores in one dashboard with enforced tier seat limits (`STARTER: 5`, `GROWTH: 15`, `UNLIMITED: 999`).
  - **Self-Serve White-Label Branding**: Agencies customize their brand name and HTTPS logo URL.
  - **Commercial PDF Client Audit Reports**: Print-ready white-label reports featuring Executive Summary, 4 KPIs, verifiable Raw AI Answer evidence cards, citation links, live visibility observations, and next-step action plans.
  - **Prospect Audit Generator**: Run live Perplexity pitch audits for prospective clients without installing the app, printable as white-label PDFs.

### 7. Scheduled AI Rank Monitor (`/cron/monitor`)
- Only explicitly enabled saved searches are scheduled. Existing RankHistory rows remain available but do not trigger paid checks. Merchants who relied on automatic rechecks must save and start the searches they want to keep monitoring.
- Save up to 50 unique query, brand/domain and engine combinations per shop for free. Start checks on a paid plan. Successful checks use one monthly AI query and append RankHistory. A failed request refunds the monthly query and is eligible for retry after 15 minutes. The optional provider request cap still counts attempts.
- The first check uses the latest matching history as a baseline when available. Further checks use the previous scheduled observation. An unconfirmed position is not a decline. Email is a separate opt-in per search, using the Shopify store address at signup. Email delivery is best effort. Pause clears the recipient. Removing a search preserves historical results.
- Apply the RankWatch table and regenerate Prisma Client before serving traffic. Call the scheduler more frequently than CRON_MIN_INTERVAL_HOURS (default 24) to distribute checks across invocations.
- Auth via `x-cron-secret` header (or `?secret=`) matched against `CRON_SECRET`; capped at `CRON_MAX_CHECKS` (default 10, max 50) checks per invocation.
- Example Cloud Scheduler job: `gcloud scheduler jobs create http rankpulse-monitor --schedule="0 6 * * *" --uri="https://<app-url>/cron/monitor" --headers="x-cron-secret=..." --http-method=POST`.

### 8. Knowledge Base Facts Audit (`/app/knowledge`)
- Reads the store's real Knowledge Base facts (`metaobjects(type: "shopify--knowledge-base-fact")`, requires `read_metaobjects`) and compares them with the live `/policies/refund-policy` and `/policies/shipping-policy` pages.
- Flags: unpublished Shopify-drafted facts, unaccepted Shopify suggestions (`suggested_*` fields), published facts referencing an expired year, return-window mismatches between a published fact and the policy page, missing coverage of returns / shipping / contact topics, and leftover legacy `shopify--qa-pair` entries before the Jan 15, 2027 standalone-app sunset.

### 9. 🛡 Admin Risk & Usage Console (`/admin`)
- Cookie-authenticated owner dashboard (`HttpOnly; SameSite=Lax; Secure`, SHA-256 + `timingSafeEqual`) to monitor cross-store API usage, estimated costs, Waitlist leads, and provision/revoke SHA-256 hashed Agency Keys.

---

## Tech Stack & Architecture

- **Framework**: Remix (Vite) + React + Shopify Polaris + App Bridge
- **Database**: PostgreSQL + Prisma ORM (with idempotent startup bootstrap `scripts/init-db.mjs` & `/health` schema verification probe)
- **AI Engines**: OpenRouter (`perplexity/sonar`, `openai/gpt-4o-mini-search-preview`), DeepSeek / OpenAI-compatible LLMs, Volcano Engine Ark (`doubao-seedream-5-5-261028`)
- **Deployment**: Google Cloud Run (Docker multi-stage build with GNU `coreutils` timeout protection)

---

## Pricing & Quotas

| Tier | Price | Monthly GEO Optimizations | Image Credits (1K=1 / 2K=2) | Live AI Queries | Rank History |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Free** | `$0/mo` | 5 | 4 | 5 | 3 |
| **Starter** | `$19/mo` | 200 | 60 | 50 | 25 |
| **Pro** | `$49/mo` | Unlimited | 200 | 300 | 200 |
| **Scale** | `$99/mo` | Unlimited | 500 | 1,000 | 500 |

- **Agency White-Label Tiers**: Starter `$99/mo` (up to 5 stores) · Growth `$199/mo` (up to 15 stores) · Unlimited `$299/mo` (unlimited stores).

---

## Security & Compliance

- **Atomic Quota Control**: All text, image, live query, and public check quotas use atomic conditional `updateMany` pre-deduction with automatic failure rollback.
- **Billing Integrity**: Exact plan mapping with `SCALE > PRO > STARTER > FREE` precedence; unrecognized active subscription names log `[Billing Alert]` and preserve the merchant's current tier rather than silently downgrading.
- **GDPR Webhooks** (`app/routes/webhooks.compliance.tsx`): Handles `CUSTOMERS_DATA_REQUEST`, `CUSTOMERS_REDACT`, and retryable `SHOP_REDACT` purging all 9 store-related tables (including custom `www.` domain variants in `WaitlistLead` and `PublicReport`).

---

## Local Development & Deployment

```bash
# 1. Install dependencies & generate Prisma Client
npm install
npx prisma generate

# 2. Configure environment variables (see .env.example)
cp .env.example .env

# 3. Typecheck & production build
npm run typecheck
npm run build

# 4. Deploy Theme App Extension & metafield definitions to Shopify
npx shopify app deploy
```

For Google Cloud Run deployment details, see [DEPLOY_GCP.md](./DEPLOY_GCP.md).

## Shopping Monitor rollout

- Generate Prisma Client and apply the additive ShopSettings columns (lastPriceCheckAt, monitorCursor) before serving this release. The existing startup bootstrap includes both fields. Back up PostgreSQL before deployment.
- Configure CRON_SECRET, a Perplexity provider, RESEND_API_KEY and MAIL_FROM (a verified sender). Schedule authenticated POST requests to /cron/monitor. Each call selects up to five due paid stores by default, rotates one enabled watch target per store (one optimized product if the list is empty), and checks the latest Shopify data. Adjust invocation frequency for your store count.
- Enable email in AI Shopping Monitor. Only new scheduled mismatches trigger emails. A verified match closes the corresponding product and engine issue. Ambiguous evidence leaves it open. Mixed sources and variable prices need manual review.
- Image credits now debit monthly allowance first and purchased balance second. Historical purchased consumption was not tracked separately. Reconcile legacy balances using available billing records before rollout. No historical balance is automatically clawed back.
- Local checks with Node 22.13+ or 24: run npm test, npm run typecheck and npm run build. On a development shop, verify a paid plan, a single-price product, a variable-price product, a repeated mismatch, recovery, email delivery, and a one-time purchase with its webhook replay.
- Keep the existing runtime OAuth scopes until the store and deployed Shopify app configuration grant read_metaobjects. Verify Knowledge Base authorization in staging before changing runtime scopes.

### Variant and country checks

In AI Shopping Monitor, choose a product and expand **Check a specific variant and country**.
The preview uses Shopify Admin GraphQL contextualPricing, 50 variants per page. The shop default and US, CA, GB, AU, DE, FR, ES, IT, JP and CN are available. Shopify can fall back to default pricing when a market is inactive. The preview does not consume a query. A manual check refreshes the offer and verifies its product ID before reserving a query.

These checks require the cited product URL to match the variant parameter and, when a destination was selected, the country parameter. Regional paths or subdomains alone do not establish this. A missing or conflicting reference leaves the issue open for review. Links are classified from citation metadata, not fetched or treated as proof of causality. A matching compare-at amount is a diagnostic clue. No regional price is written to the global product schema.

Apply the additive HallucinationAlert variantId, country and variantLabel columns before enabling this build. Old rows use empty strings and remain product-wide. Batch checks stay product-wide. Scheduled checks can use saved variants. A scoped recheck preserves the original variant, country and engine.

### Product events and usage accounting

Apply the additive ProductJob and ApiUsage tables and indexes before switching traffic. The startup bootstrap includes idempotent DDL. Back up the target database and verify the schema in staging first.

1. Leave PRODUCT_QUEUE_ASYNC=false during rollout. The authenticated webhook writes a durable job and attempts inline processing. A pending job returns 503 so Shopify can retry. Run the worker even in inline mode to recover abandoned work and clean up completed events.
2. Schedule an authenticated POST to /cron/products every minute using the x-cron-secret header matching CRON_SECRET. Give the caller enough time for a 40-second polling window plus the final product operation. Each invocation claims up to 20 jobs. This endpoint is independent of /cron/monitor.
3. Confirm the worker can drain a test event before setting PRODUCT_QUEUE_ASYNC=true. In async mode the webhook acknowledges after the PostgreSQL insert. If the scheduler stops, jobs remain queued. Switch the flag off for new traffic and drain existing jobs before retiring the scheduler.
4. Check /admin for pending/running and terminal failures. The worker makes up to five attempts with 30, 60, 120 and 240 second retry delays. Expired leases can be reclaimed after three minutes. Successful jobs are retained for 30 days for deduplication. Terminal failures require investigation. Changing the flag does not replay them.

The worker serializes events for each shop and product. It reuses saved AI output when the optimization inputs are unchanged. A crash between a provider response and the database checkpoint can still cause a second external call. Shopify writes are not part of the database transaction. Do not use job counts as a provider invoice.

The owner dashboard counts authenticated shop AI traffic over 30 UTC calendar days by operation and model, including scheduled requests. Public checks and agency prospect searches have no merchant attribution. Failures count network and non-2xx responses. The estimate uses OpenRouter usage.cost when available and otherwise the optional RP_USD_* per-request prices for successful calls. Missing prices remain unpriced. Usage recording is best effort and never stores credentials or prompts. Resetting plan limits does not erase usage history.

For local integration tests use a dedicated empty PostgreSQL database on localhost with schema=rp_test. Run Prisma generation and db push against that test schema, then npm test, npm run typecheck, npm run build, npm run test:queue and npm run test:webhook in order. The webhook test exercises the built server with signed requests and mocked external APIs.

### Watchlist and AI-tagged order reporting

- Deploy the additive WatchTarget table and indexes before this build. In AI Shopping Monitor, paid shops can browse the Shopify catalog, choose a configured engine and save either the product or a specific variant and destination. A duplicate selection re-enables the same entry. The scheduler checks one enabled entry per due store, prioritizing unchecked and then least recently checked entries. At a daily store interval, five entries typically take at least five days for one rotation. Pausing all entries suspends price checks. Removing the final entry restores automatic rotation. Store uninstall and data redaction delete watch targets.
- Deploy the app configuration and theme extension to a development store first. The optional read_orders scope must be available and Shopify order-data access approved where applicable. Do not add this permission to the required installation scopes. The dashboard only requests access when a merchant opens the report. Storefront tagging needs the app embed and order-attribution checkbox enabled.
- The report aggregates the newest 500 orders created in the last 30 days on demand. Values are net payments in shop currency, grouped by the AI Search Source cart attribute and currency. Positive partially refunded payments count at the remaining amount. Canceled, test, fully refunded, unpaid and ambiguously tagged orders are excluded. A partial flag indicates more results. No order records are saved. Cart attributes can be missing, stale or edited and are not proof of incremental revenue.

## Optional weekly email

Apply the updated Prisma schema and run node scripts/init-db.mjs before serving traffic.
Configure RESEND_API_KEY, MAIL_FROM and CRON_SECRET (at least eight characters).
Schedule POST /cron/weekly every five minutes with an Authorization Bearer token
matching CRON_SECRET. Monitor HTTP 503 responses for delivery or configuration failures.
Each call handles up to ten due stores. A failed delivery waits 15 minutes before retry.
Missed weeks are skipped except for the most recent completed seven-day window.

All plans can opt in from the dashboard. The recipient is the Shopify store email
at signup. Turn off and re-enable to refresh a changed address. First delivery is due
seven days after signup. Instant price notifications remain independent.

## Daily AI request limit

Leave RP_DAILY_AI_REQUESTS blank to keep existing plan limits alone. A positive integer
sets an additional per-shop limit across metered provider calls for each UTC day.
Use the same setting on all web and worker instances. Configure it only after checking
normal usage in the admin dashboard. A single action can require multiple requests.
Failures, interrupted requests, retries and scheduled checks count. Public checks
without a shop identifier use separate controls. This limits requests, not dollar spend.

## Continuous integration

RankPulse CI checks pushes and pull requests targeting dev or main. It also supports
manual runs. The verify job uses Node 22, a fresh PostgreSQL 16 service and the
rp_test schema. It runs deployment preflight with fixtures, builds the server,
checks two consecutive database initializations and runs the database suites in
sequence. External provider calls in the webhook test are mocked. No Shopify or
cloud credentials are required. Deployment is a separate opt-in job after verification. See [Cloud Run setup and rollback](DEPLOY_GCP.md).

Weekly emails compare the latest recorded answer or citation position in each of
two consecutive seven-day windows for the same query, brand/domain and engine.
Up to three comparisons are shown. Missing positions are unconfirmed. A first-listed
result is not necessarily a competitor. Earlier records retain the scoring rules
in use at the time, including older Google Overview mention-based positions.

## Search opportunities

AI Shopping Monitor uses the current plan’s visible history from the past 30 days.
It compares checks for the same keyword, target and engine. Results outside the first
three positions, declined positions and unconfirmed results can appear. An unknown
position does not count as a decline. Suggestions use exact shared words in titles
and handles from up to 250 recently updated product records, skip tied matches and
require an audit issue or stale price. The list shows at most three suggestions.
It does not estimate demand, sales or search volume.

Loading a check fills the form without calling a provider. Running it uses one query.
To update JSON-LD and FAQs, select the product for that specific result and confirm
the update (one optimization). The price checker’s product selection is independent.

### Buyer question suggestions

Choose a reference product in AI Shopping Monitor. Load its current category and
options from Shopify, or use just the title. Add an optional use case and select
English or Chinese. Product names and user input keep their original language.
These templates run locally without provider calls or search volume estimates.
Use and edit fills the query without changing the target, engine or product
selected for updates. Review the question before spending a query credit.

### Share of recommendations

AI Shopping Monitor groups the plan-visible checks by target and engine. Each
rolling seven-day window uses the latest answer per exact question. Share is the
number of answers mentioning a brand divided by all distinct brand mentions
across those answers. A brand counts once per answer. The tracked target matches
by normalized full brand name or by domain and subdomain. The five leading
other brands are displayed, with all brands included in the denominator.

Changes in percentage points use only questions with eligible answers in both
windows. A dash means no comparable data. Incomplete lists, missing domains for
domain checks, historical rows without snapshots and Google Overview references
are excluded. These observations do not estimate market share or search volume.
New checks store the recommendation snapshot in RankHistory.recommendationsJson.
Apply the additive column and regenerate Prisma Client before deployment.

### Product information gaps

Select a product from a ranking result to check its current Shopify fields without an additional AI call or credit. The report compares the buyer question and up to three other recommendations with catalog keywords and options. Google AI Overview uses the question only. Missing terms do not prove a feature is absent. Verify details in Shopify, save and refresh. The separate paid JSON-LD and FAQ update uses Shopify facts and predefined query topics, excluding competitor claims and generated advice.

### Visibility after updates

New updates from ranking results link the product to the original check. The ranking page shows up to five recent linked products while their baselines remain in plan history. Positions compare the selected check with the latest subsequent check. Hit rates use all retained checks strictly before and after the update with the same query, target and engine. These are brand/domain observations, not product attribution or evidence of causality. Loading settings is free. Running a check uses the usual quota. Run the existing database initializer before serving the new version to add the nullable ProductGeoRecord.rankBaselineId column.

Paid shops can explicitly schedule recurring checks from an update card. Matching searches share one watch and one query per successful run. The first run is due no earlier than the configured interval after the latest recorded check, or immediately if overdue. Pausing also disables drop alerts for that search. Scheduling does not subscribe anyone to email. Existing weekly digest subscribers receive up to five recent linked updates with activity in the reporting week, using retained plan history through the exclusive report cutoff. Both features require the corresponding monitor and weekly cron jobs to run.
