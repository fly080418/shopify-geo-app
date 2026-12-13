import type { LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";
import { authenticate, login } from "../shopify.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) {
    // 机审或商家直接带 shop 访问根路径时，第一时间触发官方身份验证
    await authenticate.admin(request);
    throw redirect(`/app?${url.searchParams.toString()}`);
  }
  return login(request);
};

export default function Index() {
  return null;
}
