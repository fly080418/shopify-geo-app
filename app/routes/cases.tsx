import { useState } from "react";
import { Link } from "@remix-run/react";
import { LANDING_COPY, LANG_LABELS, type LandingLang } from "../utils/landing-i18n";

export default function CasesPage() {
  const [lang, setLang] = useState<LandingLang>("en");
  const t = LANDING_COPY[lang];
  const zh = lang === "zh";

  return (
    <div style={{ fontFamily: "Inter, system-ui, sans-serif", background: "#F8FAFC", minHeight: "100vh", color: "#0F172A", padding: "32px 20px 72px" }}>
      <div style={{ maxWidth: 960, margin: "0 auto" }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 32 }}>
          <Link to="/" style={{ fontWeight: 900, fontSize: 18, color: "#0F172A", textDecoration: "none" }}>← RankPulse</Link>
          <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
            <select aria-label="Language" value={lang} onChange={(e) => setLang(e.target.value as LandingLang)} style={{ padding: "6px 10px", borderRadius: 8, border: "1px solid #CBD5E1", background: "#FFFFFF", fontWeight: 700, fontSize: 12 }}>
              {(Object.keys(LANG_LABELS) as LandingLang[]).map((k) => (
                <option key={k} value={k}>{LANG_LABELS[k]}</option>
              ))}
            </select>
            <Link to="/check?mode=price" style={{ padding: "8px 16px", borderRadius: 8, background: "#5040BC", color: "#FFFFFF", fontWeight: 700, fontSize: 13, textDecoration: "none" }}>
              {t.navCheck}
            </Link>
          </div>
        </header>

        <div style={{ marginBottom: 28 }}>
          <div style={{ fontSize: 12, fontWeight: 800, color: "#5040BC", textTransform: "uppercase", marginBottom: 6 }}>{t.casesKicker}</div>
          <h1 style={{ margin: "0 0 10px", fontSize: 30, fontWeight: 900 }}>{t.casesTitle}</h1>
          <p style={{ margin: 0, fontSize: 14, color: "#475569" }}>
            {zh ? "以下案例展示独立站如何通过结构化数据修复与引用源清理，消除 AI 错价并进入推荐前列。" : "Real examples of Shopify stores fixing AI price hallucinations and winning top category citations."}
          </p>
        </div>

        <div style={{ display: "grid", gap: 18, marginBottom: 32 }}>
          {t.cases.map((cs, idx) => (
            <div key={cs.title} style={{ background: "#FFFFFF", border: "1px solid #E2E8F0", borderRadius: 16, padding: 26, boxShadow: "0 8px 24px rgba(15,23,42,0.04)" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
                <strong style={{ fontSize: 18, color: "#0F172A" }}>{cs.title}</strong>
                <span style={{ fontSize: 12, fontWeight: 800, padding: "4px 12px", borderRadius: 999, background: idx === 0 ? "#ECFDF5" : "#EEF2FF", color: idx === 0 ? "#047857" : "#4338CA" }}>
                  {cs.tag}
                </span>
              </div>
              <div style={{ display: "grid", gap: 10, fontSize: 14, lineHeight: 1.65, color: "#475569" }}>
                <div>{cs.before}</div>
                <div>{cs.fix}</div>
                <div style={{ color: "#059669", fontWeight: 700 }}>{cs.after}</div>
              </div>
            </div>
          ))}
        </div>

        <div style={{ textAlign: "center", background: "#0F172A", color: "#FFFFFF", borderRadius: 16, padding: 28 }}>
          <h3 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 900 }}>{zh ? "想看看你家店铺的真实诊断报告？" : "Want to see your store's live scorecard?"}</h3>
          <p style={{ margin: "0 0 16px", fontSize: 14, color: "#CBD5E1" }}>{zh ? "15 秒免费出结果，无需登录。" : "15-second free live check, no login required."}</p>
          <Link to="/check?mode=price" style={{ display: "inline-block", padding: "12px 24px", borderRadius: 10, background: "#10B981", color: "#064E3B", fontWeight: 800, textDecoration: "none" }}>
            {t.ctaPrice}
          </Link>
        </div>
      </div>
    </div>
  );
}
