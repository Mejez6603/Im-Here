# Creates the key that signs the Android app. Run it once, yourself:
#   powershell -ExecutionPolicy Bypass -File tools\make-signing-key.ps1
# Keep the folder it creates backed up and private. If the key or password is lost, the app
# has to be uninstalled before a newer APK can be installed.
param([string]$Folder = (Join-Path $HOME "imhere-signing"))

$ErrorActionPreference = "Stop"
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot ".."))
$Folder = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Folder)
$Folder = [IO.Path]::GetFullPath($Folder)
if (($Folder.TrimEnd('\') + '\').StartsWith($repo.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) {
    throw "Choose a folder outside the repository, so the key is never committed."
}

$keystore = Join-Path $Folder "imhere.keystore"
$encoded = Join-Path $Folder "imhere.keystore.base64.txt"
if (Test-Path $keystore) { throw "$keystore already exists. It is not overwritten." }

# keytool comes with Java and with Android Studio.
$keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
if (-not $keytool) {
    $places = @()
    if ($env:JAVA_HOME) { $places += Join-Path $env:JAVA_HOME "bin\keytool.exe" }
    if ($env:ProgramFiles) { $places += Join-Path $env:ProgramFiles "Android\Android Studio\jbr\bin\keytool.exe" }
    if ($env:ProgramFiles) {
        $places += Get-ChildItem (Join-Path $env:ProgramFiles "Java\*\bin\keytool.exe") -ErrorAction SilentlyContinue |
            Sort-Object FullName -Descending | ForEach-Object FullName
    }
    $keytool = $places | Where-Object { Test-Path $_ } | Select-Object -First 1
}
if (-not $keytool) { throw "keytool was not found. Install a JDK (for example Temurin 17) and try again." }

function Read-Password($prompt) {
    $secure = Read-Host $prompt -AsSecureString
    return (New-Object System.Net.NetworkCredential("", $secure)).Password
}
$password = Read-Password "Choose a password for the key (at least 6 characters)"
if ($password.Length -lt 6) { throw "The password needs at least 6 characters." }
if ($password -cne (Read-Password "Type it again")) { throw "The passwords are different." }

New-Item -ItemType Directory -Force $Folder | Out-Null
# Passed through an environment variable, so the password is not on the command line.
$env:IMHERE_KEY_PASSWORD = $password
try {
    & $keytool -genkeypair -keystore $keystore -storetype PKCS12 -alias imhere -keyalg RSA -keysize 2048 `
        -validity 10000 -dname "CN=ImHere" "-storepass:env" IMHERE_KEY_PASSWORD "-keypass:env" IMHERE_KEY_PASSWORD
    if ($LASTEXITCODE -ne 0) { throw "keytool could not create the key." }
} finally {
    Remove-Item Env:IMHERE_KEY_PASSWORD
}
[IO.File]::WriteAllText($encoded, [Convert]::ToBase64String([IO.File]::ReadAllBytes($keystore)))

Write-Host ""
Write-Host "Done. Now add two secrets on GitHub: Settings > Secrets and variables > Actions > New repository secret"
Write-Host "  KEYSTORE_BASE64    the whole content of $encoded"
Write-Host "  KEYSTORE_PASSWORD  the password you just chose"
Write-Host ""
Write-Host "Back up $keystore and the password. Delete the .base64.txt file after adding the secret."
Write-Host "The first app signed with this key cannot install over the old one: uninstall the old app once."
