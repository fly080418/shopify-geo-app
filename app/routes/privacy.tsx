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
        When you install the App, we access only the minimum Shopify store data
        required to operate:
      </p>
      <ul>
        <li>
          <strong>Store &amp; Product Catalog Data:</strong> Product titles,
          descriptions, vendors, categories, tags, prices, and public URLs used to
          calculate GEO scores and generate Schema.org JSON-LD and llms.txt files.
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

      <h2>3. Data Retention, Unsubscribe &amp; Deletion</h2>
      <p>
        When you uninstall the App, all active store sessions are immediately deleted.
        Upon receiving Shopify&apos;s mandatory shop redaction webhook (or upon direct
        email request), all remaining store configuration and product audit records are
        permanently erased. Waitlist emails collected via <code>/check</code> are
        retained for up to 12 months (or until you request removal). For rate-limiting on{" "}
        <code>/check</code>, we store only a one-way daily-salted SHA-256 hash rather
        than raw IP addresses. You may unsubscribe or request full data deletion at any
        time by emailing <strong>fly070418@gmail.com</strong>.
      </p>

      <h2>4. Contact Us</h2>
      <p>
        For privacy inquiries or data deletion requests, please contact:{" "}
        <strong>fly070418@gmail.com</strong>
      </p>
    </main>
  );
}
