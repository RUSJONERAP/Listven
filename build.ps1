$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
Set-Location $PSScriptRoot
if (!(Test-Path .tools/wix.exe)) { dotnet tool install wix --version 5.0.2 --tool-path .tools }
npm.cmd run build
node icon.mjs
$sdk=if(Test-Path .tools/sdk/dotnet.exe){".tools/sdk/dotnet.exe"}else{"dotnet"}
& $sdk publish desktop -r win-x64 -c Release --self-contained true -p:PublishSingleFile=true -p:EnableCompressionInSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=None -o release/app-0.2.2 -v:q
$xml = '<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs"><Fragment><ComponentGroup Id="Pages">'
$i=0
foreach($file in Get-ChildItem dist -File -Recurse){
 $relative=[IO.Path]::GetRelativePath((Resolve-Path dist).Path,$file.FullName)
 $target=if($relative.StartsWith('assets\')){'Assets'}else{'Web'}
 $path=Join-Path 'release/app-0.2.2/web' $relative
 if((Get-FileHash $path).Hash -ne (Get-FileHash $file.FullName).Hash){throw "Missing asset $relative"}
 $i++
 $xml+='<Component Id="Asset'+$i+'" Directory="'+$target+'" Guid="*"><File Source="'+$path+'" KeyPath="yes"/></Component>'
}
$xml+='</ComponentGroup></Fragment></Wix>'
Set-Content release/web.wxs $xml
.tools/wix.exe build -arch x64 installer.wxs release/web.wxs -o release/Listven-0.2.2-x64.msi
Get-FileHash release/Listven-0.2.2-x64.msi
