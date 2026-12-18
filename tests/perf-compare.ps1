#requires -Version 7.4
param(
    [string]$Before = 'release/app-0.4.0/Listven.exe',
    [string]$After = 'target/release/listven.exe',
    [ValidateRange(1,100)][int]$Series = 3,
    [ValidateSet("react","settled","launch")][string[]]$Modes = @("react","settled","launch")
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location "$PSScriptRoot/.."
$executables = @{before = $Before; after = $After}
foreach ($exe in $executables.Values) {
    if (!(Test-Path -LiteralPath $exe -PathType Leaf)) {throw "Missing executable $exe"}
}
$output = ".tools/compare-$([guid]::NewGuid())"
New-Item -ItemType Directory -Path $output -Force | Out-Null
$oldMode = $env:DEEP
try {
    foreach ($mode in $Modes) {
        $env:DEEP = $mode
        $sizes = switch ($mode) {
            react {'10000'}
            settled {'0,50000'}
            launch {'0'}
        }
        $limit = switch ($mode) {
            react {1}
            settled {$Series}
            launch {2 * $Series}
        }
        for ($i=1; $i -le $limit; $i++) {
            $order = if ($i % 2) { @('before','after') } else { @('after','before') }
            foreach ($side in $order) {
                # Never append partial rows from a failed Node process.
                $attempt = 0
                do {
                    $attempt++
                    try {
                        $sample = node tests/benchmark.mjs $executables[$side] 1 $sizes
                        $sample | Add-Content -LiteralPath "$output/$mode-$side.jsonl"
                        break
                    } catch {
                        if ($LASTEXITCODE -ne -1073740791 -or $attempt -ge 3) { throw }
                        Write-Warning "Node exited with 0xC0000409 during $mode $side run $i. Retrying on a fresh test profile."
                        Start-Sleep -Seconds 1
                    }
                } while ($true)
            }
        }
        foreach ($side in 'before','after') {
            Write-Output "$mode $side"
            node tests/perf-summary.mjs "$output/$mode-$side.jsonl"
        }
    }
} finally {
    $env:DEEP = $oldMode
    Write-Output $output
}
