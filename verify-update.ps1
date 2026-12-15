param(
  [Parameter(Mandatory)][string]$Package,
  [Parameter(Mandatory)][ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$SignerSha256,
  [Parameter(Mandatory)][version]$InstalledVersion
)
$ErrorActionPreference = 'Stop'
$path = (Resolve-Path -LiteralPath $Package).Path
if ([IO.Path]::GetExtension($path) -ne '.msi') { throw 'Expected MSI' }
$signature = Get-AuthenticodeSignature -LiteralPath $path
if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate) { throw 'Invalid Authenticode signature' }
if ($signature.SignerCertificate.GetCertHashString([Security.Cryptography.HashAlgorithmName]::SHA256) -ne $SignerSha256) { throw 'Unexpected signer' }
$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($path, 0)
function Read-ListvenMsiProperty([string]$key) {
    $query = 'SELECT `Value` FROM `Property` WHERE `Property` = ''{0}''' -f $key
    $view = $db.OpenView($query)
    $view.Execute()
    $record = $view.Fetch()
    if (!$record) { throw "Missing $key" }
    $value = $record.StringData(1)
    $view.Close()
    return $value
}
if ((Read-ListvenMsiProperty UpgradeCode) -ne '{1E598B29-65E1-48B1-9AAA-67CD1D2792DF}') { throw 'Incorrect product' }
$version = [version](Read-ListvenMsiProperty ProductVersion)
if ($version -le $InstalledVersion) { throw 'Version rollback' }
Get-FileHash -Algorithm SHA256 -LiteralPath $path
