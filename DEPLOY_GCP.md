# Google Cloud Run + Supabase 零成本生产部署指南

## 1. 创建免费 PostgreSQL 数据库（Supabase）
1. 打开 [supabase.com](https://supabase.com) 注册并新建一个免费项目（Region 选 `US East` 离 Shopify 最近）。
2. 在 **Settings → Database → Connection string (URI)** 复制连接字符串（记为 `DATABASE_URL`）。
3. 将 `prisma/schema.prisma` 中的 `provider = "sqlite"` 改为 `provider = "postgresql"`。

## 2. 开通 Google Cloud 并一键部署到 Cloud Run
1. 打开 [console.cloud.google.com](https://console.cloud.google.com) 绑定香港外币卡（自动领 \$300 赠金 + Cloud Run 永久免费额度）。
2. 在本地安装 `gcloud` CLI 后登录：
   ```powershell
   gcloud auth login
   gcloud config set project 你的GCP项目ID
   ```
3. 在 `d:\mycode\shopify-geo-app` 目录下执行一键部署（自动用 Dockerfile 构建并上线，生成免费 HTTPS 域名）：
   ```powershell
   gcloud run deploy shopify-geo-app `
     --source . `
     --region us-central1 `
     --allow-unauthenticated `
     --set-env-vars "NODE_ENV=production,SHOPIFY_API_KEY=07721456ab6ad906a0f4c86db40a398a,SHOPIFY_API_SECRET=你的Secret,SCOPES=read_products,write_products,write_app_proxy,DATABASE_URL=你的Supabase连接串,LLM_API_BASE_URL=https://api.deepseek.com/v1,LLM_API_KEY=你的DeepSeek密钥,LLM_MODEL=deepseek-chat"
   ```
4. 部署完成后，控制台会输出一个永久 HTTPS 网址（如 `https://shopify-geo-app-xxxx.a.run.app`）。

## 3. 把公网地址绑定回 Shopify
1. 再补设一次 `SHOPIFY_APP_URL` 环境变量为刚才生成的 HTTPS 网址。
2. 打开 `shopify.app.toml`：
   - 将 `application_url`、`redirect_urls`、以及取消注释的 `webhooks` 和 `app_proxy` 里的域名全部替换成该 HTTPS 网址。
3. 运行 `npx shopify app deploy` 发布正式版本，即可在 Shopify Partners 后台提交 **App Store 官方审核**！
