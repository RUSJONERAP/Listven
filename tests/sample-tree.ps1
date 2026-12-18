# One JSON line per sample. Never emit command lines or unrelated process data.
while ($null -ne ($line = [Console]::ReadLine())) {
  $ids = @($line.Split(',') | ForEach-Object { [int]$_ })
  $tree = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CommandLine,Name
  do {
    $new = @($tree | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId)
    $ids += $new
  } while ($new.Count)
  $rows = foreach ($proc in $tree) {
    if ($proc.ProcessId -notin $ids) { continue }
    $p = Get-Process -Id $proc.ProcessId -ErrorAction SilentlyContinue
    if (!$p) { continue }
    $role = $proc.Name
    if ($proc.CommandLine -match '--type=([\w-]+)') { $role = $Matches[1] }
    if ($proc.CommandLine -match '--utility-sub-type=([\w.]+)') { $role = $Matches[1] }
    @{id=$p.Id;role=$role;ws=$p.WorkingSet64;private=$p.PrivateMemorySize64;cpu=$p.TotalProcessorTime.TotalMilliseconds}
  }
  [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{ms=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();rows=@($rows)} -Depth 4))
}
