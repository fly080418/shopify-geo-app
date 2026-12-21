<#
.SYNOPSIS
  RankPulse 一键部署到 Google Cloud Run（自动读取本地 .env 注入环境变量，零手动网页输入）
.EXAMPLE
  .\scripts\deploy.ps1 -Env staging
  .\scripts\deploy.ps1 -Env prod
#>
param(
  [ValidateSet("staging", "prod")]
  [string]$Env = "staging",
  [string]$Region = "europe-west1",
  [switch]$CheckOnly
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = if ($Env -eq "staging") {
  "$root\.env.staging"
} else {
  "$root\.env"
}

if (-not (Test-Path $envFile)) {
  Write-Error "未找到环境变量文件: $envFile"
  exit 1
}

# 解析本地 .env 文件（不提交 Git，安全注入）
$vars = @{}
Get-Content $envFile | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
    $idx = $line.IndexOf("=")
    $k = $line.Substring(0, $idx).Trim()
    $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
    if ($k) { $vars[$k] = $v }
  }
}

foreach ($key in @("DATABASE_URL", "SHOPIFY_API_KEY", "SHOPIFY_API_SECRET", "SHOPIFY_APP_URL", "LLM_API_BASE_URL", "LLM_API_KEY", "LLM_MODEL")) {
  if ([string]::IsNullOrWhiteSpace($vars[$key])) { throw "Missing required setting: $key" }
}
if ($vars["DATABASE_URL"] -notmatch '^postgres(ql)?://') { throw "Expected a PostgreSQL DATABASE_URL" }
$appUrl = $null
if (-not [Uri]::TryCreate($vars["SHOPIFY_APP_URL"], [UriKind]::Absolute, [ref]$appUrl) -or
    $appUrl.Scheme -ne 'https' -or -not $appUrl.Host -or $appUrl.UserInfo) {
  throw "Expected HTTPS SHOPIFY_APP_URL"
}
if ($Env -eq "prod" -and ($vars["SHOPIFY_APP_URL"] -match 'staging' -or $vars["SHOPIFY_BILLING_TEST"] -match '^(true|1)$')) {
  throw "Production cannot use staging URLs or test billing"
}
$cap = $vars["RP_DAILY_AI_REQUESTS"]
if ($cap -and ($cap -notmatch '^[1-9][0-9]*$' -or [double]$cap -gt 2147483647)) {
  throw "Invalid RP_DAILY_AI_REQUESTS"
}
if ($vars["PRODUCT_QUEUE_ASYNC"] -eq "true" -and ([string]$vars["CRON_SECRET"]).Trim().Length -lt 8) {
  throw "Async queue requires CRON_SECRET of at least eight characters"
}

$serviceName = if ($Env -eq "prod") { "rankpulse-geo" } else { "rankpulse-geo-staging" }
$envPairs = @(
  "NODE_ENV=production",
  "SCOPES=read_products,write_products,write_app_proxy,read_metaobjects",
  "LLM_API_BASE_URL=$($vars['LLM_API_BASE_URL'])",
  "LLM_MODEL=$($vars['LLM_MODEL'])",
  "LLM_API_KEY=$($vars['LLM_API_KEY'])",
  "DATABASE_URL=$($vars['DATABASE_URL'])",
  "SHOPIFY_API_KEY=$($vars['SHOPIFY_API_KEY'])",
  "SHOPIFY_API_SECRET=$($vars['SHOPIFY_API_SECRET'])"
)

if ($vars.ContainsKey("SHOPIFY_APP_URL") -and $vars["SHOPIFY_APP_URL"]) {
  $envPairs += "SHOPIFY_APP_URL=$($vars['SHOPIFY_APP_URL'])"
}

if ($vars["SHOPIFY_SCALE_PUBLISHED"] -and $vars["SHOPIFY_SCALE_PUBLISHED"] -cnotin @("true","false")) {
  throw "SHOPIFY_SCALE_PUBLISHED must be true or false"
}
foreach ($key in @("ADMIN_SECRET", "PRODUCT_QUEUE_ASYNC", "ARK_API_KEY", "ARK_IMAGE_MODEL", "PUBLIC_CHECK_DAILY_LIMIT", "PUBLIC_CHECK_DISABLED", "PUBLIC_CHECK_IP_SALT", "OPENROUTER_GEMINI_MODEL", "OPENROUTER_CHATGPT_SEARCH_MODEL", "OPENAI_SEARCH_MODEL", "OPENROUTER_CLAUDE_MODEL", "RP_USD_OPTIMIZATION", "RP_USD_SIMULATION", "RP_USD_RANK", "RP_USD_AUDIT", "RP_USD_VISUAL_PLAN", "RP_USD_IMAGE_1K", "RP_USD_IMAGE_2K", "RP_USD_SERP", "CRON_SECRET", "CRON_MAX_CHECKS", "CRON_MIN_INTERVAL_HOURS", "SENTRY_DSN", "SHOPIFY_SCALE_PUBLISHED", "SHOPIFY_APP_STORE_URL", "SHOPIFY_APP_REVIEW_URL", "LEAD_NOTIFY_EMAIL", "RESEND_API_KEY", "MAIL_FROM", "PERPLEXITY_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "SERPAPI_API_KEY")) {
  if ($vars[$key]) { $envPairs += "$key=$($vars[$key])" }
}
$testBilling = if ($Env -eq "staging" -and $vars["SHOPIFY_BILLING_TEST"] -eq "true") { "true" } else { "false" }
$envPairs += "SHOPIFY_BILLING_TEST=$testBilling"
if ($vars.ContainsKey("RP_DAILY_AI_REQUESTS")) { $envPairs += "RP_DAILY_AI_REQUESTS=$cap" }
if ($Env -eq "staging" -and $vars["STAGING_TEST_SHOPS"]) { $envPairs += "STAGING_TEST_SHOPS=$($vars['STAGING_TEST_SHOPS'])" }
if ($CheckOnly) {
  Write-Host "Configuration validated for $serviceName. No deployment performed."
  return
}
$delimiter = [Guid]::NewGuid().ToString("N")
$envArg = "^$delimiter^" + ($envPairs -join $delimiter)

Write-Host ">>> 正在一键部署 [$Env] 到 Cloud Run 服务: $serviceName ($Region)..." -ForegroundColor Cyan
Set-Location $root
$startupFlags = @("--command=", "--args=")
if ($Env -eq "prod") {
  $startupFlags += @("--no-traffic", "--tag=launch-candidate")
}
gcloud run deploy $serviceName @startupFlags `
  --source . `
  --region $Region `
  --allow-unauthenticated `
  --min-instances 0 `
  --max-instances 2 `
  --update-env-vars "$envArg"

if ($LASTEXITCODE -ne 0) { throw "Cloud Run deployment failed." }
if ($Env -eq "prod") {
  Write-Host "Production candidate only. Verify /health, the NAT path, session pooler and Shopify login before promoting."
} else {
  Write-Host "Staging deployment complete."
}
