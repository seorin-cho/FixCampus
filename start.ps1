$ErrorActionPreference='Stop'
Set-Location $PSScriptRoot
if (!(Test-Path campus.sqlite) -or (Get-Item campus.sqlite).Length -eq 0) {
 do {
  $secret=Read-Host 'Set admin password (8-128 characters)' -AsSecureString
 } until ($secret.Length -ge 8 -and $secret.Length -le 128)
 $env:ADMIN_PASSWORD=[Net.NetworkCredential]::new('', $secret).Password
}
Write-Host 'Admin: admin@campus.local'
node server.js

