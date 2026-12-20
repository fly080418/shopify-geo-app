# RankPulse 的 Cloud Run 部署与验收

## 配置隔离

项目使用 PostgreSQL。为 staging 和 prod 分别准备数据库、Shopify 应用、HTTPS 地址和密钥。
从 .env.example 复制配置，测试环境使用 .env.staging，生产使用 .env。请勿提交密钥。
在仓库根目录执行以下只读预检。预检不连接 Shopify 或 Cloud Run，也不验证凭据是否有效。

~~~powershell
./scripts/deploy.ps1 -Env staging -CheckOnly
./scripts/deploy.ps1 -Env prod -CheckOnly
~~~

部署脚本不会为 staging 回退读取 .env。异步任务需要 CRON_SECRET，并需另行配置调度。
仅测试环境可设置 SHOPIFY_BILLING_TEST=true。生产部署脚本明确关闭测试计费。
RP_DAILY_AI_REQUESTS 留空可关闭每日上限。使用 --update-env-vars 时省略的其他变量会保留原有云端值。
部署前核对目标项目、服务、环境变量及密钥管理方式，避免在共享终端记录带有凭据的命令。

## 测试环境验收

1. 在独立测试数据库执行 README 中的本地集成测试，并运行 ./tests/deploy.test.ps1。
2. 核对 gcloud 当前项目和区域后，执行 ./scripts/deploy.ps1 -Env staging。脚本会更新测试服务。
3. 检查启动日志与 GET /health。返回 200 说明生成的 Prisma 客户端所需表和标量列都能解析。
   503 表示数据库不可用或结构不完整。探针不验证字段类型、索引、RLS 策略或外部服务。
4. 在开发店验证安装授权、商品诊断、主题嵌入、访客分析权限、测试订阅和取消、异步任务、卸载及重新安装。
   确认实际 Shopify 应用配置和运行时授权一致，特别是知识库所需的 read_metaobjects 和可选 read_orders。
5. 验收完成并备份生产数据库后，明确指定 -Env prod 才会部署生产服务。部署 Cloud Run 不会发布 Shopify 主题扩展或提交应用审核。

## GitHub Actions 发布与回滚

默认只运行验证。先通过现有部署方式为每个环境配置独立的 Cloud Run 服务、运行时密钥、数据库和 HTTPS 地址。
发布任务只更新代码和流量，沿用已有服务配置。要求一个现有版本承接 100% 流量，默认 run.app 地址及候选版本地址可访问 /health。
服务名分别为 rankpulse-geo-staging 和 rankpulse-geo。应用容器启动时会同步数据库结构，候选版本也会执行此步骤。
只发布兼容旧代码的数据库变更，先备份。回滚流量不会恢复数据库或 Shopify 主题扩展。

1. 为 staging 和 production 分别建立 GitHub Environment。分别限制到 dev 和 main，生产配置人工审核人。
2. 在两个环境中分别设置 GCP_PROJECT_ID、GCP_WIF_PROVIDER、GCP_SERVICE_ACCOUNT，可选 GCP_REGION（默认 europe-west1）。
   为各自的 Google Cloud Workload Identity Federation 设置仓库、分支和环境限制。使用不同服务账号，
   仅授予对应环境的 Cloud Run 源码构建、部署、版本读取、流量管理及所需运行身份使用权限。不要上传 JSON 私钥。
3. 在仓库级 Variables 设置 STAGING_CD_ENABLED=true 后，下一次 dev 推送通过 verify 才会发布测试服务。
   PR 只执行验证。工作流进入默认分支 main 后才可以在 Actions 页面手动运行。
4. 生产发布需单独设置仓库变量 PRODUCTION_CD_ENABLED=true。在 RankPulse CI 选择 main，
   operation 选 deploy，confirmation 输入 rankpulse-geo。默认 verify 仅测试。缺少开关或确认时 release 会跳过。
5. 回滚时在 main 选择 rollback，输入相同确认值，在 revision 填入上次发布摘要中的完整旧版本名。
   回滚复用已有版本。验证失败、分流状态或版本已删除时应先检查 Cloud Run 控制台。
6. 查看 release 任务和摘要确认实际生效版本。候选检查通过才切换流量，切换后再次检查。
   若新版本不健康且仍独占流量，脚本尝试恢复原版本并再次检查。云端故障或任务中断时须核对实际流量。

本地运行 node --test tests/cloud-run.test.mjs 可测试模拟切流和回滚，无需云端权限。
