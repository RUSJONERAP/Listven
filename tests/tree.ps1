param([int]$RootId)
$tree=Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId
$ids=@($RootId)
do{$new=@($tree|Where-Object {$_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids}|ForEach-Object ProcessId);$ids+=$new}while($new.Count)
function Measure-ListvenTree {Get-Process -Id $ids -ErrorAction SilentlyContinue |Measure-Object -Property CPU,WorkingSet64,PrivateMemorySize64 -Sum}
$a=Measure-ListvenTree; Start-Sleep -Seconds 4;$b=Measure-ListvenTree
"processes $($b[0].Count) CPU per core $([math]::Round(($b[0].Sum-$a[0].Sum)*25,2))% WS $([math]::Round($b[1].Sum/1MB,1)) MiB private $([math]::Round($b[2].Sum/1MB,1)) MiB"
