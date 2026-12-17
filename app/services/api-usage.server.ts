import prisma from "../db.server";
import { priceCall } from "./usage-policy";

export async function meteredFetch(
  shop: string | undefined,
  operation: string,
  model: string,
  url: string,
  init: RequestInit
) {
  if (!shop) return fetch(url, init);
  let response: Response | undefined;
  try {
    response = await fetch(url, init);
    return response;
  } finally {
    // Never store prompts, keys, response text or URLs. Metering failures must not replay paid requests.
    try {
      let reported: unknown;
      if (response?.ok && new URL(url).hostname === "openrouter.ai") {
        const body = await response
          .clone()
          .json()
          .catch(() => null);
        reported = body?.usage?.cost;
      }
      const day = new Date().toISOString().slice(0, 10);
      const key = { shop, day, operation, model: model.slice(0, 128) };
      const failures = response?.ok ? 0 : 1;
      const { costMicros, unpriced } = priceCall(
        reported,
        failures ? undefined : process.env["RP_USD_" + operation.toUpperCase()]
      );
      await prisma.apiUsage.upsert({
        where: { shop_day_operation_model: key },
        create: { ...key, calls: 1, failures, costMicros, unpriced },
        update: {
          calls: { increment: 1 },
          failures: { increment: failures },
          costMicros: { increment: costMicros },
          unpriced: { increment: unpriced },
        },
      });
    } catch {
      console.warn("Could not record AI request usage", operation);
    }
  }
}
