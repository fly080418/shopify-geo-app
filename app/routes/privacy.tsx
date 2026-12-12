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
      <h1>Privacy Policy — AI Search Optimizer (GEO)</h1>
      <p>
        <strong>Effective Date:</strong> December 2026
      </p>
      <p>
        AI Search Optimizer (GEO) (&quot;the App&quot;) provides Generative Engine
        Optimization tools for Shopify merchants. This Privacy Policy describes how
        information is collected, used, and protected when you install or use the App.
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
          <strong>No Customer Personal Data:</strong> The App does not read, store,
          or process any shopper/customer personally identifiable information (PII),
          orders, or payment details.
        </li>
      </ul>

      <h2>2. How We Use Information</h2>
      <p>
        Public product catalog text is processed solely to generate AI-readable
        summaries, FAQs, JSON-LD structured data, and store llms.txt files at the
        merchant&apos;s request. We never sell or share merchant data with third-party
        advertisers.
      </p>

      <h2>3. Data Retention &amp; Deletion</h2>
      <p>
        When you uninstall the App, all active store sessions are immediately deleted.
        Upon receiving Shopify&apos;s mandatory shop redaction webhook (or upon direct
        email request), all remaining store configuration and product audit records are
        permanently erased.
      </p>

      <h2>4. Contact Us</h2>
      <p>
        For privacy inquiries or data deletion requests, please contact:{" "}
        <strong>support@rankpulselabs.com</strong>
      </p>
    </main>
  );
}
