import type { ActionFunctionArgs } from "@remix-run/node";
import { receiveProductEvent } from "../services/product-webhook.server";

export const action = ({ request }: ActionFunctionArgs) => receiveProductEvent(request, "update");
