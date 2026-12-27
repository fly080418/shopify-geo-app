import type { LoaderFunctionArgs } from "@remix-run/node";
import { redirect } from "@remix-run/node";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const url = new URL(request.url);
  if (url.searchParams.get("shop")) {
    throw redirect(`/app?${url.searchParams.toString()}`, {
      headers: { "Cache-Control": "no-store" },
    });
  }
  throw redirect("https://rankpulsegeo.com");
};

export default function Index() {
  return null;
}
