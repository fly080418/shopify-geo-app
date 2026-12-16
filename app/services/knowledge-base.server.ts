import { findStalePolicyYear } from "./check.server";

type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> }
  ) => Promise<Response>;
};

export interface KnowledgeBaseFact {
  id: string;
  handle: string;
  title: string;
  value: string;
  suggestedValue: string;
  category: string;
  source: string; // admin | storefront | manual | unknown
  published: boolean;
  hasPendingSuggestion: boolean;
  updatedAt: string;
  isAdminPointer: boolean;
}

export interface KnowledgeBaseAuditIssue {
  severity: "fail" | "warn" | "info";
  label: string;
  detail: string;
}

export interface KnowledgeBaseAudit {
  ok: boolean;
  error?: string;
  migrationDeadline: string;
  total: number;
  published: number;
  unpublished: number;
  pendingSuggestions: number;
  sources: Record<string, number>;
  issues: KnowledgeBaseAuditIssue[];
  facts: KnowledgeBaseFact[];
}

const KB_FACTS_QUERY = `#graphql
  query KnowledgeBaseFacts {
    metaobjects(type: "shopify--knowledge-base-fact", first: 250) {
      nodes {
        id
        handle
        updatedAt
        fields {
          key
          value
        }
      }
    }
  }
`;

const LEGACY_QA_QUERY = `#graphql
  query LegacyKnowledgeBaseQaPairs {
    metaobjects(type: "shopify--qa-pair", first: 50) {
      nodes {
        id
      }
    }
  }
`;

function parseFields(fields: Array<{ key?: string | null; value?: string | null }> | undefined): Record<string, string> {
  const map: Record<string, string> = {};
  for (const field of fields || []) {
    if (field && typeof field.key === "string") {
      map[field.key] = typeof field.value === "string" ? field.value : "";
    }
  }
  return map;
}

function parseFactNode(node: {
  id?: string;
  handle?: string;
  updatedAt?: string;
  fields?: Array<{ key?: string | null; value?: string | null }>;
}): KnowledgeBaseFact {
  const fields = parseFields(node.fields);
  const handle = String(node.handle || "");
  const value =
    fields.value_string || fields.value || fields.answer || fields.text || fields.content || "";
  const suggestedKey = Object.keys(fields).find(
    (k) => k.startsWith("suggested_") && fields[k] && fields[k].trim().length > 0
  );
  const suggestedValue = suggestedKey
    ? fields.suggested_value_string || fields[suggestedKey] || ""
    : "";
  const isAdminPointer = /^shopify:\/\//i.test(value.trim());
  const rawSource = (fields.source || (isAdminPointer ? "admin" : "unknown")).toLowerCase();
  const source = ["admin", "storefront", "manual"].includes(rawSource) ? rawSource : "unknown";
  return {
    id: String(node.id || ""),
    handle,
    title: (fields.title || fields.question || fields.name || handle || "Untitled fact").trim(),
    value: value.trim(),
    suggestedValue: suggestedValue.trim(),
    category: (fields.category || fields.type || "").trim(),
    source,
    // Drafted storefront facts stay unpublished until reviewed; published is exposed as "true"/"false".
    published: fields.published === undefined ? true : fields.published.toLowerCase() === "true",
    hasPendingSuggestion: Boolean(suggestedKey),
    updatedAt: String(node.updatedAt || ""),
    isAdminPointer,
  };
}

export async function fetchKnowledgeBaseFacts(
  admin: AdminGraphqlClient
): Promise<{ ok: boolean; facts: KnowledgeBaseFact[]; legacyQaCount: number; error?: string }> {
  try {
    const res = await admin.graphql(KB_FACTS_QUERY);
    const json = (await res.json()) as {
      data?: {
        metaobjects?: {
          nodes?: Array<{
            id?: string;
            handle?: string;
            updatedAt?: string;
            fields?: Array<{ key?: string | null; value?: string | null }>;
          }>;
        };
      };
      errors?: Array<{ message?: string }>;
    };
    if (json.errors && json.errors.length > 0) {
      const msg = json.errors.map((e) => e.message || "GraphQL error").join("; ");
      const scopeHint = /access|scope|denied|forbidden/i.test(msg)
        ? " The app likely needs the read_metaobjects scope (re-authorize the app after updating scopes)."
        : "";
      return { ok: false, facts: [], legacyQaCount: 0, error: `${msg}.${scopeHint}` };
    }
    const nodes = json.data?.metaobjects?.nodes || [];
    const facts = nodes.map(parseFactNode);

    let legacyQaCount = 0;
    try {
      const legacyRes = await admin.graphql(LEGACY_QA_QUERY);
      const legacyJson = (await legacyRes.json()) as {
        data?: { metaobjects?: { nodes?: Array<unknown> } };
      };
      legacyQaCount = legacyJson.data?.metaobjects?.nodes?.length || 0;
    } catch {
      legacyQaCount = 0;
    }

    return { ok: true, facts, legacyQaCount };
  } catch (err) {
    return {
      ok: false,
      facts: [],
      legacyQaCount: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function extractDaysNear(text: string, keywordRe: RegExp): number | null {
  const low = text.toLowerCase();
  const kw = low.search(keywordRe);
  if (kw === -1) return null;
  const window = low.slice(Math.max(0, kw - 120), kw + 200);
  const m = window.match(/\b(\d{1,3})\s*(?:-\s*day|days?)\b/i);
  if (!m) return null;
  const days = Number.parseInt(m[1], 10);
  return Number.isFinite(days) && days > 0 && days <= 365 ? days : null;
}

export function auditKnowledgeBaseFacts(
  facts: KnowledgeBaseFact[],
  policyTexts: { refund: string; shipping: string },
  opts?: { fetchError?: string; legacyQaCount?: number }
): KnowledgeBaseAudit {
  const issues: KnowledgeBaseAuditIssue[] = [];
  const sources: Record<string, number> = {};
  for (const fact of facts) {
    sources[fact.source] = (sources[fact.source] || 0) + 1;
  }
  const publishedFacts = facts.filter((f) => f.published);
  const unpublishedFacts = facts.filter((f) => !f.published);
  const pendingFacts = facts.filter((f) => f.hasPendingSuggestion);

  if (opts?.fetchError) {
    issues.push({
      severity: "fail",
      label: "Knowledge Base not readable",
      detail: opts.fetchError,
    });
  } else if (facts.length === 0) {
    issues.push({
      severity: "fail",
      label: "No Knowledge Base facts found",
      detail:
        "AI agents querying Shopify's Storefront MCP get no store facts. Review and publish facts under Sales channels > Agentic > Knowledge base.",
    });
  }

  if (unpublishedFacts.length > 0) {
    issues.push({
      severity: "warn",
      label: `${unpublishedFacts.length} drafted fact(s) unpublished`,
      detail: `Shopify-drafted facts stay hidden from AI agents until you publish them: ${unpublishedFacts
        .slice(0, 5)
        .map((f) => f.title)
        .join(", ")}${unpublishedFacts.length > 5 ? "…" : ""}`,
    });
  }

  if (pendingFacts.length > 0) {
    issues.push({
      severity: "warn",
      label: `${pendingFacts.length} fact(s) have unaccepted Shopify suggestions`,
      detail: `Review and accept/reject updates: ${pendingFacts
        .slice(0, 5)
        .map((f) => f.title)
        .join(", ")}${pendingFacts.length > 5 ? "…" : ""}`,
    });
  }

  // Stale dates inside facts that are already published to AI agents.
  const stalePublished = publishedFacts.filter(
    (f) => !f.isAdminPointer && findStalePolicyYear(f.value) !== null
  );
  if (stalePublished.length > 0) {
    issues.push({
      severity: "fail",
      label: `${stalePublished.length} published fact(s) reference an outdated year`,
      detail: `Published facts containing expired dates: ${stalePublished
        .slice(0, 5)
        .map((f) => `${f.title} (${findStalePolicyYear(f.value)})`)
        .join(", ")}. AI agents can quote expired terms.`,
    });
  }

  // Return-window mismatch between published facts and the live refund policy page.
  const policyDays = extractDaysNear(policyTexts.refund || "", /return|refund/);
  if (policyDays !== null) {
    const mismatched = publishedFacts.filter((f) => {
      if (f.isAdminPointer) return false;
      const blob = `${f.title} ${f.value}`;
      if (!/return|refund/i.test(blob)) return false;
      const factDays = extractDaysNear(blob, /return|refund/);
      return factDays !== null && factDays !== policyDays;
    });
    if (mismatched.length > 0) {
      issues.push({
        severity: "fail",
        label: "Return window mismatch with storefront policy",
        detail: `Policy page says ${policyDays}-day returns, but published fact(s) say otherwise: ${mismatched
          .slice(0, 5)
          .map((f) => f.title)
          .join(", ")}. AI agents may quote the wrong return window.`,
      });
    }
  }

  // Category coverage among published facts (non-product info agents ask about most).
  const coverageChecks: Array<{ label: string; re: RegExp }> = [
    { label: "returns/refunds", re: /return|refund/i },
    { label: "shipping/fulfillment", re: /shipping|delivery|fulfil/i },
    { label: "contact details", re: /contact|email|phone|support/i },
  ];
  if (facts.length > 0) {
    const missing = coverageChecks
      .filter(
        (check) =>
          !publishedFacts.some((f) => check.re.test(`${f.title} ${f.category} ${f.value}`))
      )
      .map((check) => check.label);
    if (missing.length > 0) {
      issues.push({
        severity: "warn",
        label: "Published facts do not cover core topics",
        detail: `No published fact found for: ${missing.join(", ")}. These are the non-product questions AI agents answer most often.`,
      });
    }
  }

  if ((opts?.legacyQaCount || 0) > 0) {
    issues.push({
      severity: "warn",
      label: `${opts?.legacyQaCount} legacy QA-pair metadata entries still exist`,
      detail:
        "Old Knowledge Base app entries (shopify--qa-pair) can duplicate manual facts. Verify both stay consistent before the Jan 15, 2027 app sunset.",
    });
  }

  return {
    ok: !opts?.fetchError,
    error: opts?.fetchError,
    migrationDeadline: "2027-01-15",
    total: facts.length,
    published: publishedFacts.length,
    unpublished: unpublishedFacts.length,
    pendingSuggestions: pendingFacts.length,
    sources,
    issues,
    facts,
  };
}
