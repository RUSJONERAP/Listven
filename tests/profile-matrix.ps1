#requires -Version 7.4
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot/.."
# Keep dependencies identical for opt-level and CGU. ThinLTO affects the graph.
$variants = [ordered]@{
    default = @('--config','profile.release.lto=false')
    cgu1 = @('--config','profile.release.lto=false','--config','profile.release.package.listven.codegen-units=1')
    opt2 = @('--config','profile.release.lto=false','--config','profile.release.package.listven.opt-level=2')
    thin = @('--config','profile.release.lto="thin"')
}
$root = '.tools/profile-matrix'
New-Item -ItemType Directory -Force $root | Out-Null
foreach ($name in $variants.Keys) {
    $extra = $variants[$name]
    cargo build --release --locked --workspace @extra
    New-Item -ItemType Directory -Force "$root/$name" | Out-Null
    Copy-Item target/release/listven.exe,target/release/listven-mcp.exe "$root/$name/"
}
# Avoid measuring launches while a compiler is running.
$old = $env:DEEP
try {
    $env:DEEP = 'launch'
    foreach ($name in $variants.Keys) {
        node tests/benchmark.mjs "$root/$name/listven.exe" 5 0 > "$root/$name.jsonl"
        Get-Item "$root/$name/listven.exe" | Select-Object FullName, Length
        node tests/perf-summary.mjs "$root/$name.jsonl"
    }
} finally {
    $env:DEEP = $old
}
