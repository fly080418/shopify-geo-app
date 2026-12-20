import { cancelShopJobs } from "../services/product-queue";
import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  if (topic !== "APP_UNINSTALLED") return new Response(null, { status: 400 });
  await prisma.$transaction(async tx => {
    await cancelShopJobs(tx, shop);
    await tx.rankWatch.deleteMany({ where: { shop } });
    await tx.watchTarget.deleteMany({ where: { shop } });
    await tx.session.deleteMany({ where: { shop } });
    await tx.shopSettings.updateMany({
      where: { shop },
      data: {
        plan: "FREE", autoOptimize: false, digestEmail: "", digestNextAt: null,
        digestRetryAt: null, weeklyReportEnabled: false, weeklyReportEmail: "",
      },
    });
  });

  return new Response(null, { status: 200 });
};
