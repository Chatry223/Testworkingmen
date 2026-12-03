$ErrorActionPreference = "Stop"
Set-Location (Split-Path -Parent $PSScriptRoot)

$secureToken = $null
$apiToken = $null
$pointer = [IntPtr]::Zero

try {
    $nodeVersionText = (& node -p "process.versions.node" 2>$null)
    if ($LASTEXITCODE -ne 0 -or [string]::IsNullOrWhiteSpace($nodeVersionText)) {
        throw "Node.js is not installed or is not available in PATH."
    }

    $nodeVersion = [version]$nodeVersionText.Trim()
    if ($nodeVersion -lt [version]"22.12.0") {
        throw "Node.js 22.12.0 or later is required. Detected: $nodeVersion"
    }

    Write-Host "VolveEdge Cloudflare setup" -ForegroundColor Cyan
    Write-Host "The token is entered as a hidden value and is not written into the repository."
    Write-Host ""

    $secureToken = Read-Host "Cloudflare API Token" -AsSecureString
    if ($secureToken.Length -eq 0) {
        throw "The Cloudflare API token cannot be empty."
    }

    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    try {
        $apiToken = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    }
    finally {
        if ($pointer -ne [IntPtr]::Zero) {
            [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
            $pointer = [IntPtr]::Zero
        }
    }

    $accountId = (Read-Host "Cloudflare Account ID (32 hexadecimal characters)").Trim()
    if ($accountId -notmatch '^[a-fA-F0-9]{32}$') {
        throw "Invalid Cloudflare Account ID. It must contain exactly 32 hexadecimal characters."
    }

    $d1Name = Read-Host "EU D1 database name [volveedge]"
    if ([string]::IsNullOrWhiteSpace($d1Name)) { $d1Name = "volveedge" }
    if ($d1Name -notmatch '^[a-zA-Z0-9_-]{1,63}$') {
        throw "D1 name must be 1-63 letters, numbers, underscores or hyphens."
    }

    $env:CLOUDFLARE_API_TOKEN = $apiToken
    $env:CLOUDFLARE_ACCOUNT_ID = $accountId
    $env:CLOUDFLARE_D1_NAME = $d1Name

    Write-Host ""
    Write-Host "Installing project dependencies..." -ForegroundColor Yellow
    npm install --no-audit --no-fund
    if ($LASTEXITCODE -ne 0) { throw "npm install failed." }

    Write-Host ""
    Write-Host "Provisioning/reusing the EU D1 database, generating secrets and deploying..." -ForegroundColor Yellow
    npm run setup
    if ($LASTEXITCODE -ne 0) { throw "VolveEdge setup failed." }

    Write-Host ""
    Write-Host "Setup completed." -ForegroundColor Green
    Write-Host "Private access details: .deployment-info.txt"
    Write-Host "Keep .deployment-info.txt and .deployment-secrets.json private."
}
finally {
    if ($pointer -ne [IntPtr]::Zero) {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
    }
    Remove-Item Env:CLOUDFLARE_API_TOKEN -ErrorAction SilentlyContinue
    Remove-Item Env:CLOUDFLARE_ACCOUNT_ID -ErrorAction SilentlyContinue
    Remove-Item Env:CLOUDFLARE_D1_NAME -ErrorAction SilentlyContinue
    $apiToken = $null
    if ($secureToken) { $secureToken.Dispose() }
}
