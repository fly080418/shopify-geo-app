/**
 * Lightweight transactional mailer via Resend HTTP API (zero extra npm dependencies).
 * Configure RESEND_API_KEY (and optionally MAIL_FROM) in environment variables.
 * Safely no-ops with structured log when RESEND_API_KEY is not configured.
 */

export interface MailSendResult {
  sent: boolean;
  skipped?: boolean;
  id?: string;
  error?: string;
}

function getMailConfig() {
  const apiKey = (process.env.RESEND_API_KEY || "").trim();
  const from = (process.env.MAIL_FROM || "RankPulse Alerts <alerts@rankpulsegeo.com>").trim();
  return { apiKey, from };
}

function publicAppUrl() {
  return (process.env.SHOPIFY_APP_URL || "https://rankpulsegeo.com").replace(/\/$/, "");
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  deliveryKey?: string;
}): Promise<MailSendResult> {
  const { apiKey, from } = getMailConfig();
  if (!apiKey) {
    console.info(`[mailer] RESEND_API_KEY not configured; skipping delivery`);
    return { sent: false, skipped: true };
  }
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        ...(params.deliveryKey ? { "Idempotency-Key": params.deliveryKey } : {}),
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
        text: params.text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      console.error(`[mailer] Resend failed (${res.status}):`, errText.slice(0, 240));
      return { sent: false, error: `HTTP ${res.status}` };
    }
    const data = (await res.json().catch(() => ({}))) as { id?: string };
    return { sent: true, id: data.id };
  } catch (err) {
    console.error("[mailer] send error:", err);
    return { sent: false, error: err instanceof Error ? err.message : "unknown" };
  }
}

export async function sendCheckChecklistEmail(params: {
  to: string;
  storeDomain: string;
  keyword: string;
  checklist: string[];
}): Promise<MailSendResult> {
  const safeStore = params.storeDomain.replace(/[<>]/g, "");
  const safeKw = params.keyword.replace(/[<>]/g, "");
  const itemsHtml = params.checklist
    .map((c) => `<li style="margin-bottom:8px;line-height:1.6;">${c.replace(/[<>]/g, "")}</li>`)
    .join("");
  const html = `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">
      <h2 style="margin-bottom:8px;">Your AI Visibility &amp; Price Guard Checklist for ${safeStore}</h2>
      <p style="color:#475569;font-size:14px;">Prompt audited: <strong>${safeKw}</strong></p>
      <ol style="padding-left:20px;font-size:14px;color:#1e293b;">${itemsHtml}</ol>
      <p style="margin-top:20px;font-size:13px;color:#475569;">
        Run another free 15-second audit anytime at
        <a href="${publicAppUrl()}/check?utm_source=email&utm_medium=transactional&utm_campaign=checklist" style="color:#059669;font-weight:700;">${publicAppUrl()}/check</a>.
      </p>
      <p style="margin-top:16px;font-size:11px;color:#94a3b8;">
        Sent by RankPulse — AI visibility &amp; price error guard for Shopify.
      </p>
    </div>
  `;
  const text = `Your RankPulse AI Checklist for ${safeStore} (${safeKw}):\n\n${params.checklist
    .map((c, i) => `${i + 1}. ${c}`)
    .join("\n")}\n\nRe-audit anytime: ${publicAppUrl()}/check?utm_source=email&utm_medium=transactional&utm_campaign=checklist`;

  return sendTransactionalEmail({
    to: params.to,
    subject: `Your AI Search & Price Guard Checklist for ${safeStore}`,
    html,
    text,
  });
}

export async function sendPriceAlertEmail(params: {
  to: string;
  shop: string;
  productTitle: string;
  shopifyPrice: string;
  aiQuotedPrice: string;
  engine: string;
}): Promise<MailSendResult> {
  const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const html = `
    <div style="font-family:Inter,system-ui,sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">
      <div style="padding:12px 16px;background:#fef2f2;border:1px solid #fecaca;border-radius:10px;color:#991b1b;font-weight:700;margin-bottom:16px;">
        ⚠ AI Price Hallucination Alert · ${escape(params.shop)}
      </div>
      <p style="font-size:14px;line-height:1.6;">
        RankPulse Price Error Guard detected a price discrepancy on <strong>${escape(params.engine)}</strong> for:
      </p>
      <div style="padding:14px 16px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:14px;">
        <div><strong>Product:</strong> ${escape(params.productTitle)}</div>
        <div><strong>Shopify Live Price:</strong> ${escape(params.shopifyPrice)}</div>
        <div style="color:#dc2626;"><strong>AI Quoted Price:</strong> ${escape(params.aiQuotedPrice)}</div>
      </div>
      <p style="margin-top:16px;font-size:13px;color:#475569;">
        Open RankPulse → AI Shopping Monitor in Shopify Admin to review the source and recheck.
      </p>
      <p style="margin-top:12px;font-size:12px;color:#475569;">
        Know another store with an AI price error? Share the free checker:
        <a href="${publicAppUrl()}/check?utm_source=email&utm_medium=price_alert&utm_campaign=share" style="color:#059669;font-weight:700;">${publicAppUrl()}/check</a>
      </p>
    </div>
  `;
  const text = `[RankPulse Price Alert] ${params.shop}\nProduct: ${params.productTitle}\nShopify Live: ${params.shopifyPrice}\nAI (${params.engine}) Quoted: ${params.aiQuotedPrice}\n\nOpen RankPulse in Shopify Admin to fix & re-audit.\nFree checker for another store: ${publicAppUrl()}/check?utm_source=email&utm_medium=price_alert&utm_campaign=share`;

  return sendTransactionalEmail({
    to: params.to,
    subject: `[Price Error Guard] Review AI quote for ${params.productTitle}`,
    html,
    text,
  });
}
