import { PrismaClient } from "@prisma/client";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

export async function waitForDatabase(open, pause = sleep) {
  for (let n = 1; n <= 12; n++) {
    const client = open();
    try {
      await client.$queryRawUnsafe("SELECT 1");
      return;
    } catch (err) {
      const code = err.errorCode ?? err.code;
      if (!["P1001","P1002","P1008","P1017","P2024","ETIMEDOUT","ECONNRESET"].includes(code) || n === 12)
        throw new Error("Database unavailable (" + (code || "unknown") + ")");
      console.warn("Database unavailable, retrying", n, code);
    } finally {
      await client.$disconnect();
    }
    await pause(2500);
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = new URL(process.env.DATABASE_URL);
  url.searchParams.set("connect_timeout","5");
  url.searchParams.set("connection_limit","1");
  await waitForDatabase(() => new PrismaClient({datasources:{db:{url:url.href}}}));
  console.log("Database reachable");
}
