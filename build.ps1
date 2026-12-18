#requires -Version 7.4
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location $PSScriptRoot
$version = '0.4.1'
$base = "Listven-$version-x64"
$folder = "release/app-$version"
$wix = if (Test-Path .tools/wix.exe) { '.tools/wix.exe' } else { (Get-Command wix.exe).Source }
npm.cmd ci
npm.cmd run build
cargo fmt --all -- --check
cargo clippy --workspace --release --locked --all-targets -- -D warnings
cargo test --workspace --release --locked
cargo build --release --locked --workspace
New-Item $folder -ItemType Directory -Force | Out-Null
Copy-Item -LiteralPath 'target/release/listven.exe' -Destination "$folder/Listven.exe"
Copy-Item -LiteralPath "target/release/listven-mcp.exe" -Destination "$folder/listven-mcp.exe"
node tests/verify-release.mjs "$folder/Listven.exe"
if (Test-Path 'release/app-0.2.2/Listven.exe') {
  node tests/migrate.mjs release/app-0.2.2/Listven.exe "$folder/Listven.exe"
}
& $wix build -arch x64 installer.wxs -o "release/$base.msi"
Compress-Archive -LiteralPath "$folder/Listven.exe","$folder/listven-mcp.exe" -DestinationPath "release/$base-portable.zip" -Force
if (Test-Path 'release/Listven-0.4.0-x64.msi') { ./tests/installer.ps1 }
$files = "$base.msi","$base-portable.zip","app-$version/Listven.exe","app-$version/listven-mcp.exe"
$files | ForEach-Object {
  $hash=(Get-FileHash -Algorithm SHA256 -LiteralPath "release/$_").Hash
  "$hash  $_"
} | Set-Content -Encoding ascii "release/$base-SHA256SUMS.txt"
Get-Content "release/$base-SHA256SUMS.txt"
