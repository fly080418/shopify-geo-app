import { publicPageHeaders } from "../services/security-headers.server";

export default function PrivacyPolicyPage() {
  return (
    <main
      style={{
        maxWidth: 760,
        margin: "48px auto",
        padding: "0 20px",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        lineHeight: 1.7,
        color: "#1a1a1a",
      }}
    >
      <h1>Privacy Policy — RankPulse: AI SEO &amp; GEO</h1>
      <p>
        <strong>Effective Date:</strong> December 2026
      </p>
      <p>
        RankPulse: AI SEO &amp; GEO (&quot;the App&quot;, operated by RankPulse Labs) provides Generative Engine
        Optimization tools for Shopify merchants. This Privacy Policy describes how
        information is collected, used, and protected when you install or use the App or our public web tools.
      </p>

      <h2>1. Information We Collect</h2>
      <p>
        The information we use depends on which features you enable.
      </p>
      <ul>
        <li>
          <strong>Store &amp; Product Catalog Data:</strong> Product titles,
          descriptions, vendors, categories, tags, prices, and public URLs used to
          calculate GEO scores and generate Schema.org JSON-LD and llms.txt files.
        </li>
        <li>
          <strong>Store administration.</strong> We store Shopify sessions and access tokens, store domains,
          plan and usage records, product checks, generated content, monitoring targets and price alerts.
          For recommendation comparisons, we save the brand names returned for a tracked query and whether each matches the target.
          We record when a store first opens the dashboard, completes a product audit, manually optimizes
          a product or shows an active subscription, and whether it returns on days 7 and 30.
          We use these store-level events to understand adoption and retention.
          Agency accounts may reference stores assigned to them for reporting.
        </li>
        <li>
          <strong>Storefront referrals.</strong> The theme embed checks whether Shopify allows analytics
          before using browser session storage or reporting recognized AI referrals. It reads the referring
          hostname or the utm_source parameter and sends the source and landing path to RankPulse.
          Depending on your embed settings, it can also send an event to your analytics setup and add
          the source and landing path to the Shopify cart. These attributes may appear on the order.
          We also record crawler activity separately.
        </li>
        <li>
          <strong>Optional order reporting.</strong> When you authorize order access and open the report,
          we read recent order attributes, cancellation and test flags, and net payments in store currency.
          We use the AI Search Source tag for aggregation. Other custom attributes may contain personal information.
          We do not save order records or send them to AI providers. We do not request card details or customer contact fields.
        </li>
        <li>
          <strong>Public Free AI Visibility Checker (/check) &amp; Waitlist:</strong>{" "}
          When visitors use our public checker or join the waitlist, we collect the
          submitted store domain, search query, optional email address, and IP address
          (strictly for rate-limiting and abuse prevention).
        </li>
      </ul>

      <h2>2. How We Use Information &amp; Third-Party Processors</h2>
      <p>
        Public product catalog text, product images (when using AI Image Studio), and /check queries are processed
        solely to generate AI-readable summaries, FAQs, JSON-LD structured data, llms.txt files, product visuals, and
        live AI visibility observations. To deliver these features, submitted store domains, queries, public catalog
        fields, and product images may be transmitted internationally to third-party AI processors including{" "}
        <strong>DeepSeek</strong>, <strong>OpenRouter</strong>, <strong>Perplexity AI</strong>,{" "}
        <strong>OpenAI</strong>, and <strong>Volcano Engine Ark (Seedream)</strong>. We never sell or share merchant or
        visitor data with third-party advertisers.
      </p>

      <p>
        <strong>Public reports.</strong> Anyone with a report link can read the submitted public product price, domain,
        query, AI response, sources and check time. Do not include private information.
        <br />
        <strong>Email delivery.</strong> We use Resend to deliver requested checklists, price alerts and
        weekly reports. Each saved search also has an optional position drop alert sent to the
        Shopify store address saved when you enable it. Turn off email, pause or remove the search
        in AI Shopping Monitor to stop these messages. Removing a search keeps its result history.
        Reports may include tracked queries, brands or domains, result positions,
        first-listed results and price alert counts. It receives the recipient address and message contents. Weekly reports use the
        Shopify store email saved at signup. Turn them off on the dashboard, or turn them off and on
        again to refresh the address. Manage immediate price alerts separately in AI Shopping Monitor.
      </p>
      <p>
        <strong>Public site measurement.</strong> We count page opens, completed checks, new leads and app listing clicks by day and broad referral source. These counters store no visitor identifiers and do not link browsing to a Shopify subscription.
      </p>
      <p>
        <strong>Shared reports.</strong> Anyone with a public report link can view its results, including
        the store domain, query and AI findings. Avoid submitting confidential information.
      </p>
      <h2>3. Data Retention, Unsubscribe &amp; Deletion</h2>
      <p>
        We keep store settings and audit records to provide the service. When we process Shopify’s
        uninstall notification, we remove saved searches, app sessions and queued product jobs and disable monitoring and
        email subscriptions. Shopify’s shop deletion notification triggers removal of store records,
        linked agency assignments and matching public reports and waitlist entries from our database.
        Data already stored in Shopify or your analytics tools is managed separately in those services.
      </p>
      <p>
        The public checker uses a daily IP hash for rate limits. Cleanup runs periodically during use.
        Public reports become eligible for removal after 90 days and waitlist entries after 365 days.
        Actual deletion can occur later, depending on activity.
      </p>
      <h2>4. Contact Us</h2>
      <p>
        For privacy questions, access, removal or unsubscribe requests, email{" "}
        <a href="mailto:fly070418@gmail.com">fly070418@gmail.com</a> with the relevant store domain
        or report link. Please do not send passwords or access tokens.
      </p>
    </main>
  );
}

export const headers = () => publicPageHeaders({ "Cache-Control": "public, max-age=3600" });
