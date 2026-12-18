#requires -Version 7.4
param([string]$Previous="release/Listven-0.4.0-x64.msi",[string]$Current="release/Listven-0.4.1-x64.msi")
$ErrorActionPreference='Stop'
$installer=New-Object -ComObject WindowsInstaller.Installer
function Read-ListvenRows($database,$sql){
 $view=$database.OpenView($sql)
 [void]$view.Execute()
 while($row=$view.Fetch()){ $row.StringData(1) }
 [void]$view.Close()
}
function Read-ListvenPackage($file){
 $db=$installer.OpenDatabase((Resolve-Path $file).Path,0)
 $values=@{}
 foreach($key in 'UpgradeCode','ProductCode','ProductVersion'){
  $values[$key]=Read-ListvenRows $db "SELECT Value FROM Property WHERE Property='$key'"
 }
 $values.Upgrade=Read-ListvenRows $db "SELECT UpgradeCode FROM Upgrade"
 $values.Files=Read-ListvenRows $db "SELECT FileName FROM File"
 $values.Removal=Read-ListvenRows $db "SELECT FileName FROM RemoveFile"
 $values
}
$before=Read-ListvenPackage $Previous
$after=Read-ListvenPackage $Current
if($before.UpgradeCode -ne $after.UpgradeCode -or $before.ProductCode -eq $after.ProductCode -or $after.ProductVersion -ne '0.4.1' -or $before.UpgradeCode -notin $after.Upgrade){throw 'MSI upgrade mismatch'}
if(@($after.Files).Count -ne 2 -or !($after.Files -match 'Listven\.exe$') -or !($after.Files -match 'listven-mcp\.exe$')){throw 'Unexpected payload'}
if($after.Removal | Where-Object {$_ -notmatch 'Listven.lnk$'}){throw 'Unexpected deletion'}
$after
'PASS static MSI checks'
