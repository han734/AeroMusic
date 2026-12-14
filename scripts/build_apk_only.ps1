$ErrorActionPreference = "Stop"

$jdk21 = "C:\Program Files\Microsoft\jdk-21.0.12.101-hotspot"
if (Test-Path $jdk21) {
    $env:JAVA_HOME = $jdk21
} else {
    $env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
}
Write-Host "Using JAVA_HOME: $env:JAVA_HOME"

# 1. Update default endpoint with active LAN IP
Write-Host "Configuring default API endpoint for mobile..."
& node scripts/update_endpoint.cjs

# 2. Build Vite web bundle
Write-Host "Building web bundle (npm run build)..."
& cmd.exe /c "npm run build"
if ($LASTEXITCODE -ne 0) {
    throw "Web bundle build failed with exit code $LASTEXITCODE"
}

# 3. Sync web bundle to Android native project
Write-Host "Syncing web assets to Capacitor Android..."
& cmd.exe /c "npx.cmd cap sync android"
if ($LASTEXITCODE -ne 0) {
    throw "Capacitor sync failed with exit code $LASTEXITCODE"
}

# 4. Clean reparse points if needed
if (Test-Path "scripts/fix_reparse_points.cjs") {
    Write-Host "Cleaning reparse points..."
    & node scripts/fix_reparse_points.cjs
}

$temp = Join-Path $env:TEMP "AeroMusicBuildTemp"
if (Test-Path $temp) {
    Write-Host "Cleaning existing temp directory..."
    Remove-Item $temp -Recurse -Force
}

Write-Host "Preparing build workspace..."
New-Item -ItemType Directory -Path (Join-Path $temp "node_modules") -Force | Out-Null
Copy-Item -Path "android" -Destination (Join-Path $temp "android") -Recurse -Force
Copy-Item -Path "node_modules\@capacitor" -Destination (Join-Path $temp "node_modules\@capacitor") -Recurse -Force

if (Test-Path "node_modules\@globules-io") {
    Copy-Item -Path "node_modules\@globules-io" -Destination (Join-Path $temp "node_modules\@globules-io") -Recurse -Force
}

Write-Host "Running Gradle assembleDebug..."
Push-Location (Join-Path $temp "android")
$jh = $env:JAVA_HOME
& cmd.exe /c "set `"JAVA_HOME=$jh`" && gradlew.bat assembleDebug --no-daemon"
if ($LASTEXITCODE -ne 0) {
    Pop-Location
    Remove-Item $temp -Recurse -Force
    throw "Gradle build failed with exit code $LASTEXITCODE"
}
Pop-Location

$tempApk = Join-Path $temp "android\app\build\outputs\apk\debug\app-debug.apk"
if (Test-Path $tempApk) {
    if (-not (Test-Path "release\android")) {
        New-Item -ItemType Directory -Path "release\android" -Force | Out-Null
    }
    Copy-Item -Path $tempApk -Destination "release\android\AeroMusic.apk" -Force
    Write-Host "SUCCESS: Fresh APK compiled and copied to release/android/AeroMusic.apk"
} else {
    Write-Error "Build failed: APK not found at $tempApk"
}

Write-Host "Cleaning up temp files..."
Remove-Item $temp -Recurse -Force
