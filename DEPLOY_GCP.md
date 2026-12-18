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
