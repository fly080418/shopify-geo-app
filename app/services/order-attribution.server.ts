type Client = {
  graphql(query: string, options: { variables: Record<string, unknown> }): Promise<Response>;
};

type Order = {
  cancelledAt: string | null;
  test: boolean;
  customAttributes: Array<{ key: string; value: string | null }>;
  netPaymentSet: { shopMoney: { amount: string; currencyCode: string } };
};

const sources = new Set(["chatgpt", "perplexity", "claude", "gemini"]);
const query = `#graphql
  query TaggedPayments($after: String, $filter: String!) {
    orders(first: 100, after: $after, sortKey: CREATED_AT, reverse: true, query: $filter) {
      nodes { cancelledAt test customAttributes { key value } netPaymentSet { shopMoney { amount currencyCode } } }
      pageInfo { hasNextPage endCursor }
    }
  }`;

type Page = {
  nodes: Order[];
  pageInfo: { hasNextPage: boolean; endCursor: string | null };
};

// Keep decimal amounts exact across currencies without assuming two fractional digits.
function micros(amount: string) {
  if (!/^-?\d+(?:\.\d{1,6})?$/.test(amount)) throw new Error("Invalid Shopify amount");
  const [whole, fraction = ""] = amount.replace("-", "").split(".");
  return BigInt(whole + fraction.padEnd(6, "0")) * (amount.startsWith("-") ? -1n : 1n);
}

function decimal(value: bigint) {
  const s = value.toString().padStart(7, "0");
  return s.slice(0, -6) + "." + s.slice(-6).replace(/0+$/, "").padEnd(2, "0");
}

export async function orderSummary(admin: Client, now = Date.now()) {
  const since = new Date(now - 30 * 86400000).toISOString();
  const filter = "created_at:>='" + since + "' created_at:<='" + new Date(now).toISOString() + "'";
  const totals = new Map<string, { source: string; currency: string; orders: number; net: bigint }>();
  let after: string | null = null;
  let scanned = 0;
  let partial = false;
  for (let page = 0; page < 5; page++) {
    const response = await admin.graphql(query, { variables: { after, filter } });
    const data = (await response.json()) as { data?: { orders?: Page }; errors?: unknown[] };
    const orders = data.data?.orders;
    if (!response.ok || data.errors?.length || !orders) throw new Error("Shopify orders unavailable");
    scanned += orders.nodes.length;
    for (const order of orders.nodes) {
      if (order.test || order.cancelledAt) continue;
      const tags = order.customAttributes.filter((a) => a.key === "AI Search Source");
      const source = tags.length === 1 ? tags[0].value?.trim().toLowerCase() : null;
      if (!source || !sources.has(source)) continue;
      const { amount, currencyCode: currency } = order.netPaymentSet.shopMoney;
      const net = micros(amount);
      if (net <= 0n) continue;
      const key = source + ":" + currency;
      const row = totals.get(key) ?? { source, currency, orders: 0, net: 0n };
      row.orders++;
      row.net += net;
      totals.set(key, row);
    }
    partial = orders.pageInfo.hasNextPage;
    if (!partial) break;
    const next = orders.pageInfo.endCursor;
    if (!next || next === after) throw new Error("Invalid order cursor");
    after = next;
  }
  return {
    since,
    scanned,
    partial,
    rows: [...totals.values()].map((row) => ({ ...row, net: decimal(row.net) })),
  };
}
