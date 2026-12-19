# Deploy the current tree to the shared preview and point
# bobdev.therightpathagency.com at it (see .kiro/steering/delivery-workflow.md).
#
# Why a script: the Vercel CLI signs in with a token that expires every 8 hours.
# When it has expired, the first CLI command fails with "Not authorized" (the
# deployment may already have been created) and renews the token as it fails.
# This script renews the token BEFORE deploying, so a deploy never fails halfway
# through, and it stops with a clear message at any step that does not succeed.
#
# Never prints the token. Works in Windows PowerShell 5.1 and PowerShell 7.
# Usage (from the repo root):  powershell -NoProfile -File scripts/deploy-preview.ps1

# Not 'Stop': Windows PowerShell 5.1 turns the Vercel CLI's normal status lines
# (written to stderr) into errors. Every step checks its own result instead.
$ErrorActionPreference = 'Continue'
$scope = 'makal-financial-services-llc'
$alias = 'bobdev.therightpathagency.com'
$authFile = Join-Path $env:APPDATA 'com.vercel.cli\Data\auth.json'

function Get-TokenMinutesLeft {
  if (-not (Test-Path $authFile)) { return -1 }
  $raw = Get-Content $authFile -Raw
  if ($raw -notmatch '"expiresAt"\s*:\s*(\d+)') { return 99999 }  # no expiry recorded: a long-lived token
  $exp = [DateTimeOffset]::FromUnixTimeSeconds([int64]$Matches[1])
  return [int]($exp - [DateTimeOffset]::UtcNow).TotalMinutes
}

# 1. Make sure the sign-in is good for the whole deploy (a build takes 1-2 min).
$left = Get-TokenMinutesLeft
if ($left -lt 0 -and -not (Test-Path $authFile)) { throw 'Vercel is not signed in on this machine. Run: vercel login' }
if ($left -lt 20) {
  Write-Output "Vercel sign-in has $left minutes left; renewing it first."
  for ($i = 0; $i -lt 2; $i++) {
    vercel whoami 2>&1 | Out-Null
    if ((Get-TokenMinutesLeft) -ge 20) { break }
  }
  $left = Get-TokenMinutesLeft
  if ($left -lt 20) { throw "Could not renew the Vercel sign-in ($left minutes left). Run: vercel login" }
  Write-Output "Renewed: $left minutes left."
}

# 2. Deploy to Preview.
$out = (vercel deploy --force --scope $scope 2>&1 | Out-String)
$found = [regex]::Matches($out, 'https://right-path-agency-system-[a-z0-9]+-makal-financial-services-llc\.vercel\.app')
if ($found.Count -eq 0) {
  ($out -split "`n") | Select-Object -Last 8
  throw 'The deploy did not report a preview address (output above).'
}
$url = $found[$found.Count - 1].Value
Write-Output "Deployed: $url"

# 3. Wait for the build to finish.
$status = ''
for ($i = 0; $i -lt 30; $i++) {
  $info = vercel inspect $url --scope $scope 2>&1 | Out-String
  if ($info -match '\bstatus\s+\S*\s*(Ready|Error|Canceled|Building|Queued|Initializing)') { $status = $Matches[1] }
  if ($status -in @('Ready', 'Error', 'Canceled')) { break }
  Start-Sleep -Seconds 15
}
if ($status -ne 'Ready') { throw "The build did not finish (status: $status). Check: vercel inspect $url --logs --scope $scope" }

# 4. Point the stable preview address at it and confirm.
vercel alias set $url $alias --scope $scope 2>&1 | Out-Null
$check = vercel inspect "https://$alias" --scope $scope 2>&1 | Out-String
if ($check -notmatch [regex]::Escape($url.Replace('https://', ''))) {
  throw "$alias does not point at $url after aliasing."
}
Write-Output "Live: https://$alias -> $url (Ready)"
