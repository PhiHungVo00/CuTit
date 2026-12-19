<#
  Chủ dự án tự chạy MỘT lần trên máy có keystore. Khóa đi thẳng từ tệp vào GitHub, không in ra màn hình.
    pwsh -File tools/van-hanh/nap-khoa-github.ps1
  Việc làm: tạo Environment `phat-hanh` chỉ cho nhánh main, nạp keystore và hỏi token Cloudflare (gõ ẩn).
  Chưa bật phát hành: bước bật nằm ở cuối docs/van-hanh/TU-DONG-PHAT-HANH.md.
#>
param([string]$Repo = 'PhiHungVo00/CuTit', [string]$AccountId)
$ErrorActionPreference = 'Stop'
$moi = 'phat-hanh'

# Account ID không phải bí mật; bỏ trống thì hỏi
if (-not $AccountId) { $AccountId = Read-Host 'Dán Account ID của Cloudflare' }
if ($AccountId -notmatch '^[0-9a-f]{32}$') { throw 'Account ID phải gồm 32 ký tự 0-9, a-f' }
$file = if ($env:BECUTIT_SIGNING_PROPERTIES) { $env:BECUTIT_SIGNING_PROPERTIES } else { Join-Path $HOME '.becutit/signing/android-signing.properties' }
$p = @{}
foreach ($l in Get-Content -LiteralPath $file) { if ($l -match '^\s*([^#=\s]+)\s*=\s*(.*)$') { $p[$Matches[1]] = $Matches[2].Trim() } }
foreach ($k in 'storeFile', 'storePassword', 'keyAlias', 'keyPassword') { if (-not $p[$k]) { throw "Thiếu $k trong $file" } }
$jks = $p.storeFile -replace '^~', $HOME -replace '^/([a-zA-Z])/', '$1:/'
if (-not [IO.Path]::IsPathRooted($jks)) { $jks = Join-Path (Split-Path -Parent $file) $jks }
$jksBase64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($jks))

function Set-PhatHanhSecret([string]$Ten, [string]$GiaTri) {
  # Qua stdin: giá trị không nằm trong tham số lệnh hay lịch sử
  $psi = [Diagnostics.ProcessStartInfo]::new('gh')
  foreach ($a in 'secret', 'set', $Ten, '--env', $moi, '--repo', $Repo) { $psi.ArgumentList.Add($a) }
  $psi.RedirectStandardInput = $true
  $psi.UseShellExecute = $false
  $r = [Diagnostics.Process]::Start($psi)
  $r.StandardInput.Write($GiaTri)
  $r.StandardInput.Close()
  $r.WaitForExit()
  if ($r.ExitCode) { throw "Không nạp được $Ten" }
}

'{"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}}' | gh api -X PUT "repos/$Repo/environments/$moi" --input - --silent
if ($LASTEXITCODE) { throw 'Không tạo được Environment' }
$nhanh = gh api "repos/$Repo/environments/$moi/deployment-branch-policies" -q '.branch_policies[].name'
if ($nhanh -notcontains 'main') {
  gh api -X POST "repos/$Repo/environments/$moi/deployment-branch-policies" -f name=main --silent
  if ($LASTEXITCODE) { throw 'Không giới hạn được nhánh main' }
}

Set-PhatHanhSecret 'ANDROID_KEYSTORE_BASE64' $jksBase64
Set-PhatHanhSecret 'ANDROID_KEYSTORE_PASSWORD' $p.storePassword
Set-PhatHanhSecret 'ANDROID_KEY_ALIAS' $p.keyAlias
Set-PhatHanhSecret 'ANDROID_KEY_PASSWORD' $p.keyPassword
Set-PhatHanhSecret 'CLOUDFLARE_ACCOUNT_ID' $AccountId
Set-PhatHanhSecret 'CLOUDFLARE_API_TOKEN' (Read-Host 'Dán token Cloudflare (gõ ẩn)' -AsSecureString | ConvertFrom-SecureString -AsPlainText)
Write-Host 'Xong. Khóa chỉ dùng được từ nhánh main. Phát hành tự động vẫn đang tắt.'
