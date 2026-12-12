# Shopify AI Search Optimizer (GEO)

面向海外 Shopify 独立站的 **AI 搜索优化（GEO）插件**：
- **GEO 体检打分**：自动扫描店铺商品，给出 0~100 分的 AI 搜索友好度诊断。
- **一键 AI 优化 + JSON-LD 注入**：调用 LLM 生成 AI 购物摘要与 FAQ，写入 Shopify Metafields，并通过 Theme App Extension 自动注入商品页 `<head>`。
- **`llms.txt` 托管**：通过 Shopify App Proxy 在 `https://<店铺域名>/apps/geo` 自动提供标准 `llms.txt`。
- **内置官方订阅计费**：已接入 Shopify Billing API（Free / Starter \$19 / Pro \$49）。

## 你只需要做 3 步就能跑起来

### 1. 注册 Shopify Partners 账号并建测试店
1. 打开 [partners.shopify.com](https://partners.shopify.com) 注册免费开发者账号。
2. 在后台 **Stores → Add store → Create development store** 创建一个免费测试网店，随便添加 3~5 个商品。

### 2. 配置环境变量（可选）
复制 `.env.example` 为 `.env`：
- 不填 `LLM_API_KEY` 也能直接跑（会自动使用内置规则模板，方便你先验证全流程）。
- 填入任意 OpenAI 兼容接口（如 OpenAI `gpt-4o-mini` / DeepSeek / OpenRouter）即可开启真 AI 生成。

### 3. 一键启动联调
```bash
cd d:\mycode\shopify-geo-app
npm run dev
```
首次运行 `npm run dev` 时：
1. 终端会引导你登录刚注册的 Shopify Partners 账号。
2. 选择 **Create as a new app**，并选择你刚建好的测试店。
3. 终端给出预览链接后，在测试店安装即可看到完整界面！

## 启用前端 Schema 注入
在测试店后台进入 **Online Store → Themes → Customize → App embeds**，打开 **AI Search GEO Schema** 开关即可。
