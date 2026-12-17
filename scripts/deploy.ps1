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
  [string]$Region = "europe-west1"
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envFile = if ($Env -eq "staging" -and (Test-Path "$root\.env.staging")) {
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

$serviceName = if ($Env -eq "prod") { "rankpulse-geo" } else { "rankpulse-geo-staging" }
$envPairs = @(
  "NODE_ENV=production",
  "SCOPES=read_products,write_products,write_app_proxy",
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

foreach ($key in @("PRODUCT_QUEUE_ASYNC", "RP_USD_OPTIMIZATION", "RP_USD_SIMULATION", "RP_USD_RANK", "RP_USD_AUDIT", "RP_USD_VISUAL_PLAN", "RP_USD_IMAGE_1K", "RP_USD_IMAGE_2K", "RP_USD_SERP", "CRON_SECRET", "CRON_MAX_CHECKS", "CRON_MIN_INTERVAL_HOURS", "RESEND_API_KEY", "MAIL_FROM", "PERPLEXITY_API_KEY", "OPENROUTER_API_KEY", "OPENAI_API_KEY", "SERPAPI_API_KEY")) {
  if ($vars[$key]) { $envPairs += "$key=$($vars[$key])" }
}
$envArg = "^~^" + ($envPairs -join "~")

Write-Host ">>> 正在一键部署 [$Env] 到 Cloud Run 服务: $serviceName ($Region)..." -ForegroundColor Cyan
Set-Location $root
gcloud run deploy $serviceName `
  --source . `
  --region $Region `
  --allow-unauthenticated `
  --min-instances 0 `
  --max-instances 2 `
  --update-env-vars "$envArg"

if ($LASTEXITCODE -ne 0) { throw "Cloud Run deployment failed." }
Write-Host ">>> 部署完成！" -ForegroundColor Green
