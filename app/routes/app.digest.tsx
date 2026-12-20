import { json, type ActionFunctionArgs } from "@remix-run/node";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";

export async function action({ request }: ActionFunctionArgs) {
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const mode = (await request.formData()).get("mode");
  if (mode === "off") {
    await prisma.shopSettings.updateMany({
      where: { shop },
      data: { digestEmail: "", digestNextAt: null, digestRetryAt: null },
    });
    return json({ ok: true });
  }
  if (mode !== "on") return json({ ok: false }, 400);
  if (!process.env.RESEND_API_KEY?.trim() || (process.env.CRON_SECRET?.trim().length ?? 0) < 8)
    return json({ ok: false }, 503);
  const response = await admin.graphql("query DigestRecipient { shop { email } }");
  const result = (await response.json()) as { data?: { shop?: { email?: string } }, errors?: unknown[] };
  const email = result.data?.shop?.email?.trim();
  if (result.errors?.length || !email || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email))
    return json({ ok: false }, 422);
  await prisma.shopSettings.updateMany({
    where: { shop, digestNextAt: null },
    data: { digestEmail: email, digestNextAt: new Date(Date.now() + 7 * 86400000) },
  });
  return json({ ok: true });
}
