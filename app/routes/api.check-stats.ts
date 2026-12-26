import { json } from "@remix-run/node";
import { getUniqueCheckStats } from "../services/acquisition.server";

export async function loader() {
  try {
    const stats = await getUniqueCheckStats();
    return json(
      { ok: true, ...stats },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch {
    return json({ ok: false, error: "Stats unavailable" }, { status: 500 });
  }
}
