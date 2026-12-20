import { useAppBridge } from "@shopify/app-bridge-react";
import { useEffect, useState } from "react";
import { geoStatus } from "../services/theme-status";

export function ThemeStatus({zh, shop, apiKey}: {zh:boolean; shop:string; apiKey:string}) {
  const bridge = useAppBridge();
  const [state, set] = useState<ReturnType<typeof geoStatus> | "loading">("loading");
  const [attempt, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    let sequence = 0;
    let timer: ReturnType<typeof setTimeout>;
    async function check() {
      if (document.hidden) return;
      const id = ++sequence;
      clearTimeout(timer);
      set("loading");
      timer = setTimeout(() => { if (live && id === sequence) set("unknown"); }, 8000);
      try {
        const next = geoStatus(await bridge.app.extensions());
        if (live && id === sequence) set(next);
      } catch {
        if (live && id === sequence) set("unknown");
      } finally { if (id === sequence) clearTimeout(timer); }
    }
    void check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      live = false;
      clearTimeout(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [bridge, attempt]);
  const label = { loading: zh ? "检查中" : "Checking", active: zh ? "已开启" : "On",
    off: zh ? "未开启" : "Off", unavailable: zh ? "不可用" : "Unavailable", unknown: zh ? "无法确认" : "Unknown" };
  const href = "https://" + shop + "/admin/themes/current/editor?context=apps" +
    (state === "off" && apiKey ? "&activateAppId=" + encodeURIComponent(apiKey) + "/geo_schema" : "");
  return <div className="rp-theme-state">
    <strong>{zh ? "已发布主题 · GEO 嵌入" : "Live theme · GEO embed"}</strong>
    <span role="status" data-state={state}>{label[state]}</span>
    <small>{state === "active" ? (zh ? "请在主题编辑器核对 JSON-LD 开关。" : "Check the JSON-LD setting in the editor.") :
      state === "off" ? (zh ? "打开嵌入后请保存主题。" : "Enable the embed and save your theme.") :
      (zh ? "可在主题编辑器中确认。" : "Verify in the theme editor.")}</small>
    <a href={href} target="_blank" rel="noreferrer">{zh ? "主题编辑器" : "Theme editor"} ↗</a>
    <button type="button" onClick={() => refresh(n => n + 1)}>{zh ? "重新检查" : "Refresh"}</button>
  </div>;
}
