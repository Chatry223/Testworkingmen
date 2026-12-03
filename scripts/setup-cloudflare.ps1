$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

Write-Host "VolveEdge Cloudflare setup" -ForegroundColor Cyan
Write-Host "A Cloudflare API token with D1 Read/Edit and Workers Scripts Read/Edit is required."
Write-Host ""

$secureToken = Read-Host "Cloudflare API Token" -AsSecureString
$pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
try {
    $apiToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
}
finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
}

$accountId = Read-Host "Cloudflare Account ID (32 hexadecimal characters)"
if ($accountId -notmatch '^[a-fA-F0-9]{32}$') {
    throw "Invalid Cloudflare Account ID."
}
if ([string]::IsNullOrWhiteSpace($apiToken)) {
    throw "The Cloudflare API token cannot be empty."
}

$env:CLOUDFLARE_API_TOKEN = $apiToken
$env:CLOUDFLARE_ACCOUNT_ID = $accountId

try {
    Write-Host ""
    Write-Host "Installing project dependencies..." -ForegroundColor Yellow
    npm install
    if ($LASTEXITCODE -ne 0) { throw "npm install failed." }

    Write-Host ""
    Write-Host "Provisioning D1, creating private keys and deploying Worker..." -ForegroundColor Yellow
    npm run setup
    if ($LASTEXITCODE -ne 0) { throw "VolveEdge setup failed." }

    Write-Host ""
    Write-Host "Setup command completed." -ForegroundColor Green
    Write-Host "Private access details: .deployment-info.txt"
    Write-Host "Do not share or commit that file."
}
finally {
    Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue
    $apiToken = $null
    $secureToken.Dispose()
}
