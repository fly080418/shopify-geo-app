import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * 标准 PNG OpenGraph 分享封面路由：GET /og-image
 * X / LinkedIn / Facebook 均不支持 SVG，必须返回标准 image/png。
 * 通过资源路由直接输出二进制 PNG，完全不依赖静态托管层，100% 返回 200。
 */
export const loader = async () => {
  const filePath = path.join(process.cwd(), "public", "templates", "editorial_pedestal.png");
  try {
    const buf = await readFile(filePath);
    return new Response(buf, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
      },
    });
  } catch (err) {
    console.error("[/og-image] failed to read PNG asset:", err);
    return new Response("OG image unavailable", { status: 404 });
  }
};
