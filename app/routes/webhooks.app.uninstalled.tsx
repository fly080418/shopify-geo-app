import { cancelProductJobs } from "../services/product-queue";
import type { ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);

  await prisma.watchTarget.deleteMany({ where: { shop } });
  await cancelProductJobs(prisma, shop);
  if (session) {
    await prisma.session.deleteMany({ where: { shop } });
  }
  // 卸载时立即关闭 Auto-Pilot 并重置套餐状态（完整数据清理仍由 GDPR 48h shop/redact 执行）
  await prisma.shopSettings
    .updateMany({
      where: { shop },
      data: { plan: "FREE", autoOptimize: false, digestEmail: "", digestNextAt: null, digestRetryAt: null, weeklyReportEnabled: false, weeklyReportEmail: "" },
    });

  return new Response(null, { status: 200 });
};
