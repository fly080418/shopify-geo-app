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
  Set-Content -LiteralPath $stage -Value @($settings, "SHOPIFY_SCALE_PUBLISHED=yes")
  Assert-PreflightFailure staging 'SHOPIFY_SCALE_PUBLISHED'
  Set-Content -LiteralPath $stage -Value @($settings, "SHOPIFY_SCALE_PUBLISHED=false", "SENTRY_DSN=https://fixture.invalid/1", "SHOPIFY_APP_STORE_URL=off")
  # Capture arguments locally. Never run the installed gcloud binary.
  $captured = [System.Collections.Generic.List[string]]::new()
  function gcloud {
    foreach ($argument in $args) { $captured.Add([string]$argument) }
    Set-Variable -Name LASTEXITCODE -Value 0 -Scope 1
  }
  $previous = Get-Location
  try {
    Set-Content -LiteralPath $prod -Value @($settings, "SHOPIFY_SCALE_PUBLISHED=true", "SENTRY_DSN=https://fixture.invalid/2", "SHOPIFY_APP_STORE_URL=https://apps.shopify.com/example")
    foreach ($target in @("staging", "prod")) {
      $captured.Clear()
      & $deploy -Env $target
      $index = $captured.IndexOf("--update-env-vars")
      if ($index -lt 0) { throw "Missing env argument" }
      $parts = $captured[$index + 1].Split("^", 3)
      $entries = $parts[2] -split [regex]::Escape($parts[1])
      $expected = if ($target -eq "prod") {
        @("SHOPIFY_SCALE_PUBLISHED=true", "SENTRY_DSN=https://fixture.invalid/2", "SHOPIFY_APP_STORE_URL=https://apps.shopify.com/example")
      } else {
        @("SHOPIFY_SCALE_PUBLISHED=false", "SENTRY_DSN=https://fixture.invalid/1", "SHOPIFY_APP_STORE_URL=off")
      }
      foreach ($entry in $expected) {
        if ($entries -cnotcontains $entry) { throw "Incorrect $target value for $($entry.Split('=')[0])" }
      }
      if ($target -eq "prod" -and !$captured.Contains("--no-traffic")) { throw "Missing production safety flag" }
      if (!$captured.Contains("--command=") -or !$captured.Contains("--args=")) { throw "Missing startup reset" }
    }
  } finally {
    Set-Location $previous
  }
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
