# RankPulse Growth Playbook（GEO / Shopify App Store 获客）

目标：提高「曝光 → 安装 → 激活 → 付费 → 评价 → 推荐」每一环的转化。分「已落地（代码/文档）」和「需人工执行（账号/DNS/渠道）」两类。

---

## 0. 市场定位

- **企业级 GEO 分析**：Profound（约 $399+/mo）、AthenaHQ（约 $295+/mo）、Peec AI（约 €85+/mo）、Scrunch、Evertune —— 品牌级监测，小商家买不起。
- **Shopify 原生低价 GEO**：Alignment GEO（$1/$49/$99）、Arenza（按成交 CPS）、Verity Score、Otterly（$29 起）—— 都在打 “recommended by ChatGPT / AI visibility”。
- **RankPulse 的楔子**：
  1. **价格错误硬证据**（价格/币种核验 + 原始回答 + 来源 + 复检关闭），这是竞品普遍的空白；
  2. **一键修**（JSON-LD / FAQ / alt text / 主题嵌码），不是纯监控；
  3. **中英双语**，可低成本切华语跨境独立站卖家。

**叙事**：首屏打需求词（AI 推荐、ChatGPT 可见度），把「价格错误/币种错误」作为差异化和信任状。

---

## 1. App Store（ASO & 转化）

已更新 `APP_STORE_LISTING.md`：新标题/副标题/关键词顺序、截图脚本、demo 脚本、6 种语言草稿、Reviewer instructions。

需要人工执行：
- [ ] 按 `APP_STORE_LISTING.md` 更新 listing 文案、截图（6 张带字幕）、demo 视频；
- [ ] 逐语言填写本地化 listing（zh-CN / de / fr / es / it / ja）；
- [ ] 对照 Built for Shopify 清单补齐并申请标识；
- [ ] 上线后每周跟踪：listing views → installs、installs → first audit、评分/评价数。

---

## 2. 评价飞轮

已落地：
- 首页在 `optimizedCount > 0` 且配置了 `SHOPIFY_APP_REVIEW_URL` 时展示评价引导条（`app._index.tsx` + `.rp-review-prompt`），60 天内可关闭不再提示（localStorage `rp_review_prompt_dismissed`）。

需要人工执行：
- [ ] 在 Cloud Run 配置 `SHOPIFY_APP_REVIEW_URL`（形如 `https://apps.shopify.com/<handle>/reviews`）；
- [ ] 建 3 封邮件序列（Resend）：第 1 封（首次价值达成后 24h）、第 7 天、第 14 天，最后一封直接给评价链接；
- [ ] 目标：前 20 条评价全回复；差评 24h 内响应。

---

## 3. 公开站 SEO / GEO（已落地）

- `/` 从原来的 302 到 `/app` 改为 **可索引落地页**（`app/routes/_index.tsx`）：Hero + 3 能力 + 3 步骤 + FAQ + JSON-LD（SoftwareApplication + FAQPage）+ 全部 CTA 带 UTM；`?shop=` / `?host=` 仍按嵌入式安装流程跳转 `/app`。
- 新增 `/robots.txt`（`app/routes/robots[.]txt.tsx`）：允许 `/`、`/check`、`/sample-report`、`/ai-price-error-index`，禁止 `/app`、`/admin`、`/report/`、`/agency` 等。
- 新增 `/sitemap.xml`（`app/routes/sitemap[.]xml.tsx`）。
- 新增 `/sample-report`（`app/routes/sample-report.tsx`）：可索引的示例评分卡，导流 `/check`。
- 新增 `/ai-price-error-index`（`app/routes/ai-price-error-index.tsx`）：基于 `HallucinationAlert` 的**匿名实时聚合数据页**（总量、受影响店铺数、未关闭、复检关闭率、按引擎/错误类型分布 + 方法说明），可被媒体/社区/AI 引用。
- `/check` 补全 OG/Twitter/canonical + `WebApplication` JSON-LD；徽章嵌入代码的链接加 `utm_source=verified_badge`。
- `/report/:id` 保持 `noindex`（含商家数据），两个 `/check` CTA 加 UTM。
- 代理商 PDF（`/agency`）：非白标（未上传品牌 Logo）时报告页脚带 “Generated with RankPulse · Run a free AI visibility check” 回链；售前 Prospect Audit 报告固定带同一回链。
- 邮件（`mailer.server.ts`）：清单邮件、价格告警邮件中的公开链接统一走 `SHOPIFY_APP_URL`（回退 `https://rankpulsegeo.com`）并带 UTM，便于统计渠道。

需要人工执行：
- [ ] 把 `SHOPIFY_APP_URL` 设成自定义域名（如 `https://rankpulsegeo.com`）；在 Cloud Run / DNS 绑定域名与 TLS；
- [ ] 在 Google Search Console / Bing Webmaster 提交 `sitemap.xml`（IndexNow 可接 Bing）；
- [ ] 每次发新页面在 X/LinkedIn/Shopify 社区发一次，观察 UTM 数据（可用 GA4 或日志）；
- [ ] 给 `/check` 继续补长尾落地页（按品类/引擎，如 “ChatGPT price checker for Shopify”“Perplexity visibility checker”）。

---

## 4. 数据内容与 PR（AI Price Error Index）

已落地：`/ai-price-error-index` 实时统计页（数据来自 RankPulse 自己的 `HallucinationAlert`，带方法论与免责声明）。

需要人工执行：
- [ ] 积累 ≥ 2–4 周数据后，写一篇月度 “AI Price Error Index” 文章（抓 3 个最典型品类/错误案例，附截图），发到 RankPulse 博客/Medium/LinkedIn，并向 Shopify 相关 Newsletter、独立站社区投稿；
- [ ] 在页面上显示「样本量 / 覆盖引擎」和具体月份对比，提升可引用性；
- [ ] 邮件/社媒每次更新时引用该页面链接（带 UTM），形成持续回链。

---

## 5. 病毒与转介绍

已落地：
- 报告/代理商 PDF/邮件/徽章统一回流 `/check` 并带 UTM；
- `/check` 结果页保留 “Verified AI-Ready Store” 徽章嵌入代码（商家可贴到自己站点）。

需要人工执行：
- [ ] 设计 “白标去署名” 为 Agency Unlimited 套餐权益（当前代码：上传品牌 Logo 即隐藏 RankPulse 页脚）；
- [ ] 加入 Shopify Partner 目录 / 代理商推荐计划；给代理商专属 referral code 或在 `/agency` 显示专属注册链接；
- [ ] 商家侧推荐奖励（送图片额度/查询次数）在下一版实现（当前未有 referral 模型）；
- [ ] 对 `mailto`（agency 升级联系邮箱）换成域名邮箱，避免个人 gmail 影响信任。

---

## 6. 激活与留存（产品内）

已落地：首页评价引导条；其余暂未改。

建议下一步（按 ROI 排序）：
1. **首启 3 步**：自动识别并展示 “发现 N 个价格/资料风险” → 一键检查 → 一键修（目前无 onboarding 状态，需加 `onboardingDone` 字段/本地标记）；
2. **免费全店扫描钩子**：落地页/`/check` 增加 “免费扫描全店一次” 入口（成本低，用确定性审计，不调用 AI 查询即可给出风险数）；
3. **周报/告警分享**：价格异常告警生成公开摘要页（可带 UTM 回链），商家可转发给团队；
4. **空态与加载态**：首屏骨架屏、筛选无结果的操作建议。

---

## 7. 产品能力路线（影响付费与对比页）

1. **ChatGPT Shopping / SKU 级推荐追踪**：2026 年 GEO 竞品普遍补齐 Shopping Intelligence，这是最大的对比缺口；先做 1 个引擎的 MVP（抓取/解析 + 按 SKU 展示）。
2. **第三方信任信号**：接入 Judge.me / Loox / Yotpo 的评分评论到结构化数据（AI 推荐高度依赖 review），并给出 Reddit / YouTube / 对比站 citation gap 建议。
3. **全店定时扫描**：把批量检查从 3 个高客单商品扩到全目录定时扫描/告警（付费点）。
4. **企业/代理商报表 API**：给 Agency 提供对外数据接口或白标域名，提高客单与续费。

---

## 8. 指标体系（每周看板）

- 流量：`/check` PV/UV、来源 UTM 分布（landing / sample_report / scorecard / agency_report / email / verified_badge）、自然搜索点击；
- 转化：`/check` 提交率、waitlist 提交率、App Store impression→install、install→首次检查/首次优化；
- 留存/付费：D7/D30 回访、免费→付费转化、Agency 线索数；
- 口碑：评分、评价数、GitHub/社区提及、AI 答案中对 RankPulse 的引用（自家 dogfooding）。
