import { readFile } from "node:fs/promises";
import path from "node:path";

let cachedPng: Buffer | null = null;

/**
 * 标准 PNG OpenGraph 分享封面路由：GET /og-image
 * X / LinkedIn / Facebook 均不支持 SVG，必须返回标准 image/png。
 * 使用进程内内存缓存避免重复磁盘 I/O。
 */
export const loader = async () => {
  try {
    if (!cachedPng) {
      const filePath = path.join(process.cwd(), "public", "templates", "editorial_pedestal.png");
      cachedPng = await readFile(filePath);
    }
    return new Response(new Uint8Array(cachedPng), {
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
