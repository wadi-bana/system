$ErrorActionPreference = "Stop"
$env:JAVA_HOME = "C:\Users\user\.jdks\jbr-21.0.11"
$env:ANDROID_HOME = "C:\Users\user\AppData\Local\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
Set-Location "$PSScriptRoot\..\admin_android"
& .\gradlew.bat assembleDebug --no-daemon
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$source = Resolve-Path ".\app\build\outputs\apk\debug\app-debug.apk"
$output = "$PSScriptRoot\..\apk"
New-Item -ItemType Directory -Force -Path $output | Out-Null
Copy-Item $source "$output\wadi-bina-admin.apk" -Force
Write-Host "Created $output\wadi-bina-admin.apk"
