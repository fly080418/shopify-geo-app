import { PrismaClient } from "@prisma/client";

async function main() {
  const dbUrl = process.env.DATABASE_URL || "";
  const match = dbUrl.match(/[?&]schema=([a-zA-Z0-9_]+)/);
  const schema = match ? match[1] : "public";

  if (schema && schema !== "public") {
    const prisma = new PrismaClient();
    try {
      await prisma.$executeRawUnsafe(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
      console.log(`Ensured PostgreSQL schema "${schema}" exists.`);
    } catch (err) {
      console.error("Failed to create schema:", err);
    } finally {
      await prisma.$disconnect();
    }
  }
}

main();
