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
