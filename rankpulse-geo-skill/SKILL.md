---
name: rankpulse-geo-skill
description: >-
  Audit any Shopify or ecommerce storefront for AI Search (ChatGPT Search, Perplexity, Google AI Overviews)
  readiness: robots.txt AI bot access, No-JS price readability, Product + Offer + FAQPage JSON-LD, and live AI citation checks.
---

# RankPulse GEO Audit Skill

Use this skill when auditing a Shopify or ecommerce store for Generative Engine Optimization (GEO) and AI shopping visibility.

## 4-Step Storefront GEO Checklist

1. **Check `robots.txt` for AI Search Bots**
   - Fetch `/robots.txt` and verify `OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, and `Claude-SearchBot` are not blocked.
   - Distinguish search/shopping crawlers from training-only crawlers so high-intent AI buyers can reach product pages (PDPs).

2. **Verify No-JS Price & Stock Readability**
   - Fetch the raw HTML of a product page without executing client-side JavaScript.
   - Confirm the active variant price, ISO currency (`USD`, etc.), and stock status (`InStock`) appear in the raw HTML rather than rendering only after JS hydration.

3. **Audit `Product` + `Offer` + `FAQPage` JSON-LD**
   - Inspect `<script type="application/ld+json">` blocks on the PDP.
   - Ensure `Product` includes core spec facts (`brand`, `sku`, `material`, `color`, `size`) and `Offer` outputs the accurate live price without stale `compare_at_price` drift.
   - Add `FAQPage` schema using **Query Fan-out** (use case, sizing/specs, comparison, shipping/returns).

4. **Run a Live AI Citation & Price Check**
   - Run a free 15-second live check at `https://rankpulsegeo.com/check` (no login required) to verify how Perplexity and ChatGPT currently rank the store and whether AI quotes the exact live price.
