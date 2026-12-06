$ErrorActionPreference = "Stop"
$project = Join-Path $PSScriptRoot "..\driver_app"
$defaultJavaHome = "C:\Users\user\.jdks\jbr-21.0.11"
$defaultSdkRoot = "C:\Users\user\AppData\Local\Android\Sdk"
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -and (Test-Path (Join-Path $defaultJavaHome "bin\java.exe"))) {
    $env:JAVA_HOME = $defaultJavaHome
}
if ([string]::IsNullOrWhiteSpace($env:JAVA_HOME) -or !(Test-Path (Join-Path $env:JAVA_HOME "bin\java.exe"))) {
    throw "Set JAVA_HOME to an installed JDK 21 or add JDK 21 at $defaultJavaHome."
}
if ([string]::IsNullOrWhiteSpace($env:ANDROID_SDK_ROOT)) {
    $env:ANDROID_SDK_ROOT = $env:ANDROID_HOME
}
if ([string]::IsNullOrWhiteSpace($env:ANDROID_SDK_ROOT) -and (Test-Path $defaultSdkRoot)) {
    $env:ANDROID_SDK_ROOT = $defaultSdkRoot
}
if ([string]::IsNullOrWhiteSpace($env:ANDROID_SDK_ROOT) -or !(Test-Path $env:ANDROID_SDK_ROOT)) {
    throw "Set ANDROID_SDK_ROOT (or ANDROID_HOME) to the Android SDK."
}
$env:ANDROID_HOME = $env:ANDROID_SDK_ROOT
$env:PATH = "$(Join-Path $env:JAVA_HOME 'bin');$env:PATH"
Set-Location $project
& (Join-Path $env:JAVA_HOME "bin\java.exe") -classpath ".\gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain assembleDebug --no-daemon
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$source = Resolve-Path ".\app\build\outputs\apk\debug\app-debug.apk"
$output = $project
$artifact = Join-Path $output "driver_app.apk"
Copy-Item $source $artifact -Force
Write-Host "Created $artifact"
