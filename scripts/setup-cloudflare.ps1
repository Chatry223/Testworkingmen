$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

$nodeVersionText = (& node -p "process.versions.node" 2>$null)
if ($LASTEXITCODE -ne 0) { throw "Node.js is not installed or is not available in PATH." }
$nodeVersion = [version]$nodeVersionText.Trim()
if ($nodeVersion -lt [version]"22.12.0") {
    throw "Node.js 22.12.0 or later is required. Detected: $nodeVersion"
}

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
if ($accountId -notmatch '^[a-fA-F0-9]{32}
    throw "Invalid Cloudflare Account ID."
}
if ([string]::IsNullOrWhiteSpace($apiToken)) {
    throw "The Cloudflare API token cannot be empty."
}

$d1Name = Read-Host "D1 database name [volveedge]"
if ([string]::IsNullOrWhiteSpace($d1Name)) { $d1Name = "volveedge" }
if ($d1Name -notmatch '^[a-zA-Z0-9_-]{1,63}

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
    Remove-Item Env:CLOUDFLARE_D1_NAME -ErrorAction SilentlyContinue
    $apiToken = $null
    $secureToken.Dispose()
}
) {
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
) {
    throw "D1 name must be 1-63 letters, numbers, underscores or hyphens."
}

$env:CLOUDFLARE_API_TOKEN = $apiToken
$env:CLOUDFLARE_ACCOUNT_ID = $accountId
$env:CLOUDFLARE_D1_NAME = $d1Name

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
) {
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
