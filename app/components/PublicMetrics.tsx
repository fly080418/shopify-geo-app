import { useEffect, useRef } from "react";
import { channel } from "../services/acquisition";

function record(event: string) {
  const source = channel(new URLSearchParams(location.search).get("utm_source"));
  void fetch("/public-event?event=" + event + "&utm_source=" + source, {
    method: "POST", credentials: "omit", referrerPolicy: "origin", keepalive: true,
  }).catch(() => {});
}

export function PublicView({ event }: { event: "landing" | "checker" | "report" }) {
  const sent = useRef(false);
  useEffect(() => {
    if (!sent.current) record(event);
    sent.current = true;
  }, [event]);
  return null;
}

export function StoreLink({ url, label }: { url?: string | null; label?: string }) {
  if (!url) return null;
  return <a href={url} onClick={() => record("store")}
    style={{ display: "inline-block", padding: "12px 18px", background: "#5040bc", borderRadius: 10,
      color: "white", textDecoration: "none", fontWeight: 650 }}>{label || "View on Shopify App Store ↗"}</a>;
}
