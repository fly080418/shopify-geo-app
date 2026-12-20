import { Prisma } from "@prisma/client";

// Resolve every scalar column in one round trip without returning merchant data.
// Identifiers come only from the generated Prisma client and the configured schema.
const quote = name => '"' + name.replaceAll('"', '""') + '"';

export function schemaName(url) {
  const schema = new URL(url).searchParams.get("schema") ?? "public";
  if (!schema || schema.includes("\0")) throw new Error("Invalid database schema");
  return schema;
}

export function schemaProbe(url) {
  const schema = quote(schemaName(url));
  return Prisma.dmmf.datamodel.models.map(model => {
    const fields = model.fields.filter(field => field.kind !== "object")
      .map(field => quote(field.dbName ?? field.name)).join(", ");
    return "SELECT 1 FROM (SELECT " + fields + " FROM " + schema + "." +
      quote(model.dbName ?? model.name) + " LIMIT 0) AS probe";
  }).join(" UNION ALL ");
}
