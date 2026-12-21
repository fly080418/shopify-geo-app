# RankPulse 发布与回退

## 1 · 选择变更范围

2026-12-21 的生产基线为 main 71a14ec。dev 恢复提交 51ec9bd 保留了整合历史，文件与 a741fe6 一致。后续版本以实际远端和 Cloud Run 流量为准。

- 发布前运行 git ls-remote origin refs/heads/main refs/heads/dev，并拉取两个分支。用 git diff --stat 对比两个实际提交的文件，不要只看祖先关系。
- 生产补丁从最新 main 单独创建分支，只移植经过审核的变更。不要把包含恢复提交的整个 dev 直接合入 main，否则会撤销生产功能。也不要整体撤销恢复提交。
- Cloud Build 可独立响应 main、dev 推送。GitHub Actions 的 release 被跳过也可能已启动 Cloud Build。staging 曾自动跟随最新修订版，生产曾固定到指定修订版。每次都要核对触发器、提交、修订版和实际流量，避免同一服务并行发布。

## 2 · 旧库回归与环境配置

使用隔离的本地 PostgreSQL 和 Node 22。运行 npm ci 和 npx --no-install prisma generate。DATABASE_URL 必须指向 127.0.0.1 的 rankpulse_ci 测试库，schema=rp_test。禁止使用生产凭据。以下命令可独立验证旧库升级和查看模型差异。

```sh
node tests/upgrade.integration.mjs
npx --no-install prisma migrate diff --from-schema-datamodel tests/fixtures/main-5daaf19.prisma --to-schema-datamodel prisma/schema.prisma --script
```

测试会创建两个隔离 schema，分别验证 db push 与仅执行 init-db 的兜底路径。确认输出两条 Upgrade verified，且两次模型比对均无差异。差异 SQL 只供审阅。零流量实例启动也可能写库，上线前备份并验证恢复，在生产副本检查约束、索引、数据量与旧版兼容性。

| 变量 | 发布前核对 |
|---|---|
| SHOPIFY_APP_STORE_URL | main 未配置时使用已上架地址，off 隐藏安装入口。原 dev 未配置时隐藏。 |
| SHOPIFY_SCALE_PUBLISHED | 仅在 Shopify 管理定价已发布 Scale 后设为 true，关闭时显式设为 false。main 中现有 Scale 用户和符合 staging URL、店铺白名单两个条件的测试店仍可见。 |
| SENTRY_DSN | 按环境配置，不提交到仓库，不写入日志。 |
| DATABASE_URL | 核对 Session pooler 和 5432 端口。使用 Secret Manager 引用时，须在受控环境独立验证主机和端口，不能凭发布脚本成功推断检查已执行。不要改成明文。 |

Actions 部署脚本继承服务环境，不会自动把仓库变量注入容器。使用 Cloud Run 对应服务的容器环境变量设置，或通过 gcloud run services update 指定 --update-env-vars 和 --no-traffic，再验证新修订版。不要把密钥写入命令历史。本地 scripts/deploy.ps1 读取 .env.staging 或 .env，先用 -CheckOnly 核对配置，检查当前脚本的传递名单。空值不会清除已部署的选填变量。

## 3 · Staging 店铺验收

1. 使用 staging 自己的凭据与数据库。冷启动后完成真实登录、拉取商品、保存设置、触发一次商品更新。核对日志无 Prisma 超时和 5xx。
2. 发布测试主题，在主题编辑器启用和关闭 geo_schema，每次保存后返回首页。核对自动刷新及手动重试。嵌入状态与内部 JSON-LD 设置分别检查，再看商品页源代码有无重复价格。
3. 逐一修改优化器、提醒及 llms.txt。确认保存栏出现、放弃可还原、失败保留草稿、成功刷新后仍生效。测试未保存离开、移动端软键盘和中英文长文本。
4. 免费与付费店铺各跑一轮问答、价格对比、复测。核对额度、重复点击、市场及币种。检查移动端导航、账单页和所有促销入口。
5. 从带 utm_source 的链接进入 /check，实际完成检测并打开商店。核对来源计数、/health、/sitemap.xml、分享链接及 canonical 域名。

## 4 · 生产发布与回退

1. 记录切流前承接流量的修订版、镜像摘要、命令与参数，以及上一个确认健康的版本。确认应用域名、权限、套餐和 webhook 订阅与生产配置一致。
2. 核对 rankpulse-geo 在 europe-west1 保留 rankpulse-vpc、rankpulse-subnet、all-traffic、NAT 出口 34.156.235.243/32。检查镜像启动命令未被历史临时脚本覆盖。
3. 先用候选标签验证冷启动、/health 的 db=connected 和 schema=verified、登录、商品读取与 Shopify Admin API 来源。未通过时保持旧版流量。生产 Actions 发布路径会在候选检查后一次切换全部流量，需要分批时使用独立的手动发布窗口。
4. 切流后核对真实服务地址、登录、支付、webhook、5xx 和数据库超时。出现异常时将流量恢复到本次记录的兼容健康版本并再次验证。回退流量不会还原数据库，不自动删除列或表。
