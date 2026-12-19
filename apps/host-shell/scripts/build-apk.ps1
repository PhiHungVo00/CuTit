<#
  Build APK debug hoặc kiểm bản phát hành trên Windows.

  Vì sao cần script này: Gradle/Java trên Windows lỗi khi đường dẫn dự án có ký tự tiếng Việt
  (ví dụ "Kì cuối", "đồ án"): "Could not find or load main class GradleWrapperMain".
  Script map tạm gốc monorepo sang một ổ ảo ASCII (subst) rồi build ở đó.
  Ổ ảo phải trỏ vào GỐC repo, vì capacitor.settings.gradle tham chiếu ../../../node_modules.

  Dùng:  pnpm --filter @vietlearning/host-shell android:apk:win       (debug)
         pnpm --filter @vietlearning/host-shell android:release:win   (release, cần BECUTIT_RELEASE_CERT_SHA256 và keystore)
  Tùy chọn: -Drive X:  -JavaHome "C:\...\jdk-21"  -SkipWeb  -Release  -Flavor play|apk (mặc định play; dự án 8: hai kênh phân phối)
  -Release -AllowUnsignedLocal chỉ để build cục bộ khi không ký; không dùng với -ReleaseManifest.
  Ghi manifest cho trang giới thiệu (chỉ bản -Release ĐÃ KÝ; debug và bản chưa ký không ghi):
    -Flavor apk -ReleaseManifest apps/landing/apk-release.json -ApkUrl https://.../becutit.apk [-MinAndroid 6.0]

  Release: NODE_ENV=production => capacitor.config tắt debug WebView và mixed content;
  bắt buộc VITE_GATEWAY_URL là https (http bị chặn khi tắt mixed content). Ký app: xem nhật ký mục 5.
#>
param(
  [string]$Drive = 'B:',
  [string]$JavaHome = '',
  [switch]$SkipWeb,
  [switch]$Release,
  [switch]$AllowUnsignedLocal,
  [string]$ReleaseManifest = '',
  [string]$ApkUrl = '',
  [string]$MinAndroid = '6.0',
  [ValidateSet('play','apk')][string]$Flavor = 'play'
)
$ErrorActionPreference = 'Stop'

$hostShell = Split-Path -Parent $PSScriptRoot
$repoRoot = (Resolve-Path (Join-Path $hostShell '..\..')).Path

if ($AllowUnsignedLocal -and (-not $Release -or $ReleaseManifest)) {
  throw '-AllowUnsignedLocal chỉ dùng với -Release cục bộ, không được ghi manifest.'
}
if ($ReleaseManifest -and (-not $Release -or $Flavor -ne 'apk')) {
  throw '-ReleaseManifest cần -Release -Flavor apk (không xuất bản Play hoặc debug).'
}
if ($Release -and $SkipWeb) { throw '-Release phải dựng lại Web và đồng bộ cấu hình production.' }
if ($Release -and -not $AllowUnsignedLocal -and -not $env:BECUTIT_RELEASE_CERT_SHA256) {
  throw 'Cần BECUTIT_RELEASE_CERT_SHA256 từ chứng chỉ phát hành tin cậy. Chỉ thử cục bộ: -AllowUnsignedLocal.'
}
if ($ReleaseManifest -and -not $ApkUrl) { throw '-ReleaseManifest cần thêm -ApkUrl (địa chỉ tải APK, https://... hoặc /...).' }

if ($Release) {
  $env:NODE_ENV = 'production'
  # Lấy VITE_GATEWAY_URL theo đúng thứ tự ưu tiên của Vite (biến môi trường > .env.production.local > ...)
  $gateway = $env:VITE_GATEWAY_URL
  if (-not $gateway) {
    foreach ($f in '.env.production.local', '.env.local', '.env.production', '.env') {
      $p = Join-Path $hostShell $f
      if (Test-Path $p) {
        $line = Select-String -Path $p -Pattern '^\s*VITE_GATEWAY_URL\s*=\s*(.+)$' | Select-Object -First 1
        if ($line) { $gateway = $line.Matches[0].Groups[1].Value.Trim(); break }
      }
    }
  }
  if (-not $gateway -or -not $gateway.StartsWith('https://')) {
    throw "Bản release cần VITE_GATEWAY_URL dạng https (hiện: '$gateway'). Đặt trong apps/host-shell/.env.production.local"
  }
  Write-Host "Release: gateway = $gateway"
} else {
  $env:NODE_ENV = 'development'
}

# JDK 21 (Capacitor 7 bắt buộc)
if (-not $JavaHome) {
  $JavaHome = Get-ChildItem 'C:\Program Files\Microsoft' -Directory -Filter 'jdk-21*' -ErrorAction SilentlyContinue |
    Select-Object -First 1 -ExpandProperty FullName
}
if (-not $JavaHome -or -not (Test-Path "$JavaHome\bin\java.exe")) {
  throw 'Không tìm thấy JDK 21. Cài: winget install Microsoft.OpenJDK.21, hoặc truyền -JavaHome.'
}
$env:JAVA_HOME = $JavaHome
$env:Path = "$JavaHome\bin;$env:Path"
if (-not $env:ANDROID_HOME) { $env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk" }
if (-not (Test-Path "$env:ANDROID_HOME\platforms")) {
  throw "Chưa có Android SDK tại $env:ANDROID_HOME (xem docs/NHAT_KY_CHUYEN_DOI_MOBILE.md mục 4)."
}

# Dự án 8: APK release tự cập nhật chỉ tải từ host trong danh sách (cùng APK_DOWNLOAD_HOSTS của Gateway); rỗng ⇒ native từ chối mọi URL
if ($Release -and $Flavor -eq 'apk' -and -not (($env:APK_DOWNLOAD_HOSTS -split ',' | ForEach-Object { $_.Trim() }) -join '')) {
  throw 'Build -Release -Flavor apk cần APK_DOWNLOAD_HOSTS (host tải APK, cách nhau dấu phẩy, giống Gateway). Rỗng thì app không tự cập nhật được.'
}

if (-not $SkipWeb) {
  # Build trước các package dùng chung (native, content, shared...) vì host đọc dist/ của chúng
  Push-Location $repoRoot
  try {
    # Chỉ packages/* (có dist/); các MFE được host đọc thẳng từ src/ nên không cần build trang demo của chúng
    pnpm turbo run build --filter='./packages/*'
    if ($LASTEXITCODE) { throw 'build package phụ thuộc lỗi' }
  } finally { Pop-Location }

  Push-Location $hostShell
  try {
    $previousNodeEnv = $env:NODE_ENV
    try {
      $env:NODE_ENV = 'production'
      npx vite build
      if ($LASTEXITCODE) { throw 'vite build lỗi' }
    } finally { $env:NODE_ENV = $previousNodeEnv }
    npx cap sync android
    if ($LASTEXITCODE) { throw 'cap sync lỗi' }
  } finally { Pop-Location }

  # Kiểm tra cấu hình thật sự được chép vào app (đề phòng NODE_ENV không tới được capacitor.config.ts)
  $capJson = Get-Content (Join-Path $hostShell 'android\app\src\main\assets\capacitor.config.json') -Raw | ConvertFrom-Json
  $debugOn = [bool]$capJson.android.webContentsDebuggingEnabled
  $mixedOn = [bool]$capJson.android.allowMixedContent
  Write-Host "capacitor.config.json: webContentsDebuggingEnabled=$debugOn, allowMixedContent=$mixedOn"
  if ($Release -and ($debugOn -or $mixedOn)) { throw 'Bản release vẫn bật debug/mixed content — dừng lại' }
  $hosts = @($capJson.plugins.ApkUpdater.allowedHosts)
  Write-Host "capacitor.config.json: ApkUpdater.allowedHosts=[$($hosts -join ', ')]"
  if ($Release -and $Flavor -eq 'apk' -and $hosts.Count -eq 0) { throw 'allowedHosts rỗng trong capacitor.config.json — bản release sẽ từ chối mọi URL tải' }
}

$needsSubst = $repoRoot -match '[^\x00-\x7F]'
$buildRoot = $repoRoot
if ($needsSubst) {
  subst $Drive /d 2>$null | Out-Null
  subst $Drive $repoRoot
  $buildRoot = "$Drive\"
  Write-Host "Đường dẫn có ký tự không phải ASCII => build qua ổ ảo $Drive"
}

try {
  Push-Location (Join-Path $buildRoot 'apps\host-shell\android')
  # --no-daemon: daemon sống tiếp sẽ giữ ổ ảo và ống dẫn output, làm script treo
  $flavorCap = (Get-Culture).TextInfo.ToTitleCase($Flavor)
  $task = if ($Release) { "assemble${flavorCap}Release" } else { "assemble${flavorCap}Debug" }
  .\gradlew.bat $task --no-daemon --console=plain
  if ($LASTEXITCODE) { throw 'Gradle build lỗi' }
  if ($Release) {
    # Dùng đúng đầu ra của lần Gradle vừa chạy, không nhặt nhầm APK đã ký từ lần trước.
    $relDir = Join-Path $hostShell "android\app\build\outputs\apk\$Flavor\release"
    $meta = Get-Content (Join-Path $relDir 'output-metadata.json') -Raw | ConvertFrom-Json
    if ($meta.variantName -cne "$($Flavor)Release" -or @($meta.elements).Count -ne 1) {
      throw 'Gradle không tạo đúng một APK release của flavor đã chọn.'
    }
    $fileName = $meta.elements[0].outputFile
    $unsigned = $fileName -ceq "app-$Flavor-release-unsigned.apk"
    if (-not $unsigned -and $fileName -cne "app-$Flavor-release.apk") { throw 'Tên đầu ra APK không đúng.' }
    $apk = Join-Path $relDir $fileName
    if (-not (Test-Path -LiteralPath $apk -PathType Leaf)) { throw 'Thiếu tệp APK sau khi build.' }

    if ($unsigned) {
      if (-not $AllowUnsignedLocal -or $ReleaseManifest) { throw 'APK chưa ký, dừng phát hành.' }
      Write-Warning 'CHỈ THỬ CỤC BỘ: APK chưa ký, không được phát hành, không tạo manifest.'
    } else {
      $gate = Join-Path $PSScriptRoot 'apk-manifest.mjs'
      if ($ReleaseManifest) {
        $manifestPath = if ([IO.Path]::IsPathRooted($ReleaseManifest)) { $ReleaseManifest } else { Join-Path $repoRoot $ReleaseManifest }
        node $gate --apk $apk --flavor $Flavor --url $ApkUrl --out $manifestPath --min-android $MinAndroid
      } else {
        node $gate --apk $apk --flavor $Flavor --verify-only
      }
      if ($LASTEXITCODE -ne 0) { throw 'APK không qua kiểm tra phát hành.' }
    }
  } else {
    $apk = Join-Path $hostShell "android\app\build\outputs\apk\$Flavor\debug\app-$Flavor-debug.apk"
  }
  Write-Host "`nAPK: $apk ($([math]::Round((Get-Item -LiteralPath $apk).Length / 1MB, 1)) MB)"
} finally {
  Pop-Location
  if ($needsSubst) { subst $Drive /d | Out-Null }
}
