import type { PrismaClient } from "@prisma/client";

export async function saveQuery(prisma: PrismaClient, shop: string, keyword: string, brandOrDomain: string, engine: string) {
  const key = { shop, keyword, brandOrDomain, engine };
  return prisma.$transaction(async tx => {
    const owner = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM "ShopSettings" WHERE shop = ${shop} FOR UPDATE`;
    if (!owner.length) return false;
    if (await tx.rankWatch.findUnique({ where: { shop_keyword_brandOrDomain_engine: key } })) return true;
    if (await tx.rankWatch.count({ where: { shop } }) >= 50) return false;
    const latest = await tx.rankHistory.findFirst({ where: key, orderBy: [{ createdAt: "desc" }, { id: "desc" }] });
    await tx.rankWatch.create({ data: { ...key, rank: latest?.rank, checkedAt: latest?.createdAt } });
    return true;
  });
}
