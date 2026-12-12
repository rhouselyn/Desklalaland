$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$checkDir = Join-Path ([IO.Path]::GetTempPath()) ('deskland-controls-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $checkDir | Out-Null
foreach ($name in @('Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll', 'WebView2Loader.dll')) {
    Copy-Item -LiteralPath (Join-Path $repo "host\lib\$name") -Destination $checkDir
}
Copy-Item -LiteralPath (Join-Path $repo 'host\DesklandPreview.ico') -Destination $checkDir
$sources = @('DesktopTaskbar.cs', 'DesktopIconLight.cs', 'DesktopPet.cs', 'DesktopTrails.cs', 'DesktopHost.cs', 'Themes.cs', 'PastoralStore.cs') |
    ForEach-Object { Join-Path $repo "host\$_" }
$sources += Join-Path $PSScriptRoot 'test-wallpaper-controls.cs'
& (Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe') /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 /main:WallpaperControlsTest "/win32manifest:$repo\host\app.manifest" `
    "/out:$checkDir\test.exe" /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll `
    "/r:$checkDir\Microsoft.Web.WebView2.Core.dll" "/r:$checkDir\Microsoft.Web.WebView2.WinForms.dll" $sources
if ($LASTEXITCODE -ne 0) { throw 'Wallpaper controls test compilation failed' }
$previousProfile = $env:DESKLAND_PROFILE_DIR
try {
    $env:DESKLAND_PROFILE_DIR = Join-Path $checkDir 'profile'
    & (Join-Path $checkDir 'test.exe') (Join-Path $repo 'prototype')
    if ($LASTEXITCODE -ne 0) { throw "Wallpaper controls test failed; artifacts: $checkDir" }
} finally { $env:DESKLAND_PROFILE_DIR = $previousProfile }
