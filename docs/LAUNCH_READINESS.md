# RankPulse launch checks

## Before routing traffic

- Confirm which service hosts the embedded app. On December 19, 2026 the brand domain served /check and /health, while the Cloud Run origin in shopify.app.toml returned 404 for both. Compare deployed revisions and routing before changing OAuth URLs. Verify the app proxy and install callbacks in a development shop.
- Run node scripts/init-db.mjs against the release database before serving the new build. RankHistory.storeCited must be nullable. Historical unknowns do not count toward citation rate.
- Configure SHOPIFY_APP_STORE_URL only after the public listing is live. Leave it unset to keep the free checker as the primary action. SHOPIFY_APP_REVIEW_URL and LEAD_NOTIFY_EMAIL are separate optional settings.
- Verify a new install, product selection, a manual price check, an AI visibility query, a competitor comparison and the resulting report. Confirm the displayed credit cost before starting each paid action. Test subscription approval and cancellation in test mode and verify digest delivery in a real inbox.

## Measurement

The admin table aggregates anonymous events over 30 UTC dates. Page views and outbound clicks can repeat. They do not establish unique visitors or installs. Check completions and new leads are server-side events. Compare authenticated activation separately. Merchant reports use four rolling seven-day windows and plan-limited rank history.

## Submission

Capture current in-app screens with representative data. Review [Shopify listing requirements](https://shopify.dev/docs/apps/launch/shopify-app-store/app-store-requirements) and verify delivery of all three [mandatory privacy topics](https://shopify.dev/docs/apps/build/compliance/privacy-law-compliance) against the deployed app. Local configuration checks cannot establish delivery.

## Merchant impact release

- Before switching traffic, run node scripts/init-db.mjs with the release database. This adds PriceObservation, the three alert timestamps, rank source URLs and optional public report fields. Existing reports keep their original evidence. Historical checks without measurements are excluded.
- Confirm read_metaobjects is granted on an installed store. Check a store with more than 250 facts and compare the last page with Shopify. Verify the staging one-time purchase subscription, close the browser during a test purchase and confirm a single credit entry after delivery and replay.
- Verify the authenticated monitor job is active. A paid merchant can request a recheck after editing an offer. The next eligible shop monitoring slot after 24 hours prioritizes the oldest due request. A scheduled request runs independently of a paused recurring watch. Cancel pending requests separately. An unavailable product or failed request remains eligible for retry. Inconclusive quotes leave the incident open.
- Verify /tools/ai-price-checker and its shared report on the intended public host. Do not enter confidential data. Brand mention and return-window comparisons run locally on pasted text. Monitor sample counts and engine mix before interpreting comparisons.

## Embedded authorization smoke test

Confirm managed installation is enabled for the Shopify app and that the runtime client ID matches the staging app. Open the installed staging app from Shopify Admin in a normal browser profile. Verify that the embedded dashboard loads, reload it, then open Knowledge Base and check the granted scopes. A redirect to settings with oauth_error=same_site_cookies is a failure. Do not change browser cookie policy to mask it. Check the deployed revision and configuration separately from the public health probe. Never paste full launch URLs or session tokens into logs.
