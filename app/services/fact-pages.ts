export type AdminGraphqlClient = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> }
  ) => Promise<Response>;
};

export async function readFactPages<T>(admin: AdminGraphqlClient, query: string, visit: (node: T) => void) {
  const seen = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const response = await admin.graphql(query, { variables: { after } });
    const body = await response.json();
    const page = body.data?.metaobjects;
    if (!response.ok || body.errors?.length || !Array.isArray(page?.nodes) || typeof page.pageInfo?.hasNextPage !== "boolean") {
      const message = body.errors?.[0]?.message || "Could not read knowledge base page";
      throw new Error(message + (/access|scope|denied|forbidden/i.test(message) ? " Check read_metaobjects access." : ""));
    }
    page.nodes.forEach(visit);
    if (!page.pageInfo.hasNextPage) break;
    const next = page.pageInfo.endCursor;
    if (!next || seen.has(next)) throw new Error("Invalid knowledge base pagination cursor");
    seen.add(next);
    after = next;
  }
}
