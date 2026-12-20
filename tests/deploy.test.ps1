$ErrorActionPreference = "Stop"
$fixture = Join-Path ([IO.Path]::GetTempPath()) ("rankpulse-check-" + [guid]::NewGuid().ToString("N"))
$scriptDir = Join-Path $fixture "scripts"
$deploy = Join-Path $scriptDir "deploy.ps1"
$prod = Join-Path $fixture ".env"
$stage = Join-Path $fixture ".env.staging"
$settings = @"
SHOPIFY_API_KEY=fixture
SHOPIFY_API_SECRET=fixture
SHOPIFY_APP_URL=https://example.org
DATABASE_URL=postgresql://fixture@localhost/db
LLM_API_KEY=fixture
LLM_MODEL=fixture
LLM_API_BASE_URL=https://example.org
"@
function Assert-PreflightFailure($target, $pattern) {
  try { & $deploy -Env $target -CheckOnly }
  catch {
    if ($_.Exception.Message -match $pattern) { return }
    throw
  }
  throw "Unexpected preflight success for $target"
}
try {
  New-Item -ItemType Directory -Path $scriptDir | Out-Null
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot "../scripts/deploy.ps1") -Destination $deploy
  Set-Content -LiteralPath $prod -Value $settings
  Assert-PreflightFailure staging '\.env\.staging'
  & $deploy -Env prod -CheckOnly
  Set-Content -LiteralPath $stage -Value @($settings, "RP_DAILY_AI_REQUESTS=25")
  & $deploy -Env staging -CheckOnly
  Set-Content -LiteralPath $stage -Value @($settings, "PRODUCT_QUEUE_ASYNC=true")
  Assert-PreflightFailure staging 'CRON_SECRET'
  Set-Content -LiteralPath $stage -Value @($settings, "RP_DAILY_AI_REQUESTS=-1")
  Assert-PreflightFailure staging 'RP_DAILY_AI_REQUESTS'
  Set-Content -LiteralPath $prod -Value @($settings, "SHOPIFY_BILLING_TEST=true")
  Assert-PreflightFailure prod 'test billing'
  Write-Host "Deployment preflight tests passed."
} finally {
  foreach ($file in @($prod, $stage, $deploy)) {
    # Dotfiles are hidden on Unix. Delete only the three fixture files by path.
    [IO.File]::Delete($file)
  }
  [IO.Directory]::Delete($scriptDir)
  [IO.Directory]::Delete($fixture)
}
