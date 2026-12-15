param(
    [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
    [string]$Jdk = "C:\Program Files\Android\Android Studio\jbr"
)

$ErrorActionPreference = 'Stop'

function Invoke-BuildTool($Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Executable exited with code $LASTEXITCODE"
    }
}

$project = Join-Path (Split-Path $PSScriptRoot) 'Web app/shared'
$build = Join-Path $PSScriptRoot 'build'
$assets = Join-Path $build 'assets'
$classes = Join-Path $build 'classes'
$drawable = Join-Path $build 'res/drawable'
$tools = Join-Path $Sdk 'build-tools/36.0.0'
$platform = Join-Path $Sdk 'platforms/android-36/android.jar'
New-Item -ItemType Directory -Force -Path $assets, $classes, $drawable | Out-Null

$files = @(
    'signin/sign-in.html', 'signin/script.js', 'signin/style.css',
    'signin/logo.png', 'signin/office.jpg',
    'signin/reset-password.html', 'signin/reset-password.js',
    'mobileapp/mobile.html', 'mobileapp/mobile.js', 'mobileapp/mobile.css',
    'mobileapp/profile.html', 'mobileapp/profile.js',
    'mobileapp/Burgundy Justice Waves Background.png',
    'auth/client.js', 'auth/config.js', 'auth/guard.js', 'auth/vendor/supabase-2.49.8.js',
    'record/data.js', 'walk-ins/visits.js'
)
foreach ($file in $files) {
    $destination = Join-Path $assets $file
    New-Item -ItemType Directory -Force -Path (Split-Path $destination) | Out-Null
    Copy-Item -LiteralPath (Join-Path $project $file) -Destination $destination -Force
}
Copy-Item -LiteralPath (Join-Path $project 'signin/logo.png') -Destination (Join-Path $drawable 'protect.png') -Force

Invoke-BuildTool "$tools/aapt2.exe" @('compile', '--dir', "$build/res", '-o', "$build/resources.zip")
Invoke-BuildTool "$tools/aapt2.exe" @('link', '-I', $platform, '--manifest', "$PSScriptRoot/AndroidManifest.xml", '-o', "$build/unsigned.apk", "$build/resources.zip")
Invoke-BuildTool "$Jdk/bin/javac.exe" @('--release', '8', '-classpath', $platform, '-d', $classes, "$PSScriptRoot/MainActivity.java")
$env:JAVA_HOME = $Jdk
$classFiles = Get-ChildItem -LiteralPath $classes -Filter '*.class' -Recurse | ForEach-Object FullName
Invoke-BuildTool "$tools/d8.bat" (@('--min-api', '23', '--lib', $platform, '--output', $build) + $classFiles)
Push-Location $build
try {
    # jar uses forward slashes for asset paths when building on Windows.
    Invoke-BuildTool "$Jdk/bin/jar.exe" @('uf', 'unsigned.apk', 'classes.dex', 'assets')
} finally {
    Pop-Location
}
Invoke-BuildTool "$tools/zipalign.exe" @('-f', '4', "$build/unsigned.apk", "$build/aligned.apk")
$key = Join-Path $build 'local-test.jks'
if (!(Test-Path -LiteralPath $key)) {
    Invoke-BuildTool "$Jdk/bin/keytool.exe" @('-genkeypair', '-keystore', $key, '-storepass', 'android', '-keypass', 'android', '-alias', 'protect-test', '-dname', 'CN=PROTECT Local Test', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '3650')
}
$apk = Join-Path $build 'PROTECT.apk'
Invoke-BuildTool "$tools/apksigner.bat" @('sign', '--ks', $key, '--ks-pass', 'pass:android', '--out', $apk, "$build/aligned.apk")
Invoke-BuildTool "$tools/apksigner.bat" @('verify', $apk)
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::OpenRead($apk)
try {
    foreach ($file in $files) {
        if (!$archive.GetEntry("assets/$file")) {
            throw "APK is missing the Android asset path assets/$file"
        }
    }
} finally {
    $archive.Dispose()
}
Write-Output $apk
