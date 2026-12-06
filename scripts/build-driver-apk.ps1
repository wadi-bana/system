$ErrorActionPreference = "Stop"
$env:JAVA_HOME = "C:\Users\user\.jdks\jbr-21.0.11"
$env:ANDROID_HOME = "C:\Users\user\AppData\Local\Android\Sdk"
$env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
Set-Location "$PSScriptRoot\..\driver_app"
& .\gradlew.bat assembleDebug --no-daemon
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$source = Resolve-Path ".\app\build\outputs\apk\debug\app-debug.apk"
$output = "$PSScriptRoot\..\\driver_app"
Copy-Item $source "$output\driver_app.apk" -Force
Write-Host "Created $output\driver_app.apk"
