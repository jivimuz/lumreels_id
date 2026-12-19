# Gỡ LumReels ktanya Windows.
#   powershell -ExecutionPolicy Bypass -File install\windows\uninstall.ps1 [-Purge] [-Yes] [-DryRun]
# Xoá: %LOCALAPPDATA%\LumReels (mã app, launcher, log) + shortcut Desktop/Start Menu; matikan server LumReels sedang berjalan từ đó.
# GIỮ LẠI (trừ khi -Purge): ~/.lumreels (khoá AI đã impor, suara của tôi, gói mẫu, nháp)
#   và video đã dựng: jobs/, edits/ trong folder app được chuyển sang ~/.lumreels/backup-<ngày giờ>/ sebelum hapus.
# -Purge: hapus luôn ~/.lumreels và không giữ video đã dựng. Chỉ hapus khi path benar dạng folder LumReels
#   (tên chứa "lumreels", không phải gốc ổ / folder pengguna / hệ thống); LUMREELS_HOME atur chỗ khác thì từ chối, tự hapus tay.
# Có langkah galat → keluar dengan kode 1.
# Không hapus Node, ffmpeg, Chrome, Git (máy dapat đang pakai cho việc khác): hapus trong Settings > Apps nếu muốn.
# File này phải simpan UTF-8 có BOM (Windows PowerShell 5.1 baru baca benar teks có dấu).
param([switch]$Purge, [switch]$Yes, [switch]$DryRun)

$ErrorActionPreference = 'Stop'
try { $utf8 = New-Object System.Text.UTF8Encoding $false; [Console]::OutputEncoding = $utf8; $OutputEncoding = $utf8 } catch { }

$BaseDir = Join-Path $env:LOCALAPPDATA 'LumReels'
$AppDir = Join-Path $BaseDir 'app'
$UserData = $(if ($env:LUMREELS_HOME) { $env:LUMREELS_HOME } else { Join-Path $HOME '.lumreels' })
$links = @((Join-Path ([Environment]::GetFolderPath('Desktop')) 'LumReels.lnk'), (Join-Path ([Environment]::GetFolderPath('Programs')) 'LumReels.lnk'))

$script:Failed = 0
function Say([string]$kind, [string]$msg) {
  switch ($kind) {
    'ok' { Write-Host ('  ✓ ' + $msg) -ForegroundColor Green }
    'fail' { Write-Host ('  ✗ ' + $msg) -ForegroundColor Red; $script:Failed++ }
    'plan' { Write-Host ('  → ' + $msg) -ForegroundColor Cyan }
    default { Write-Host ('    ' + $msg) }
  }
}

# Thư mục data được phép hapus bằng -Purge? Trả '' nếu được, hoặc lý do từ chối.
function Test-PurgeTarget([string]$dir) {
  try { $full = [System.IO.Path]::GetFullPath($dir).TrimEnd('\', '/') } catch { return 'path tidak valid' }
  if (-not $full -or $full.Length -le 3) { return 'là gốc ổ đĩa' }
  $protected = @($HOME, $env:USERPROFILE, $env:LOCALAPPDATA, $env:APPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:SystemRoot, $env:ProgramData, $env:PUBLIC,
    [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('MyDocuments')) | Where-Object { $_ } | ForEach-Object { [System.IO.Path]::GetFullPath($_).TrimEnd('\', '/') }
  foreach ($p in $protected) {
    if ($full -ieq $p) { return "là folder hệ thống/pengguna ($p)" }
    if ($p.StartsWith($full + '\', [System.StringComparison]::OrdinalIgnoreCase)) { return "chứa folder hệ thống/pengguna ($p)" }
  }
  if ((Split-Path -Leaf $full) -notmatch 'lumreels') { return 'tên folder tidak ada teks "lumreels"' }
  return ''
}

Write-Host ''
Write-Host 'Gỡ LumReels' -ForegroundColor White
if ($DryRun) { Write-Host '(jalankan thử -DryRun: không hapus gì)' -ForegroundColor Cyan }
Write-Host ("  Sẽ hapus: $BaseDir và shortcut LumReels")
$purgeWhy = $(if ($Purge) { Test-PurgeTarget $UserData } else { '' })
if ($Purge -and $purgeWhy) { Say 'fail' "-Purge: KHÔNG hapus $UserData vì $purgeWhy. Kiểm tra biến LUMREELS_HOME, tự hapus tay nếu chắc chắn. Dừng, chưa hapus gì."; if ($PSCommandPath) { exit 1 } else { return } }
elseif ($Purge) { Write-Host ("  -Purge: hapus luôn data pengguna $UserData và video đã dựng") -ForegroundColor Yellow }
else { Write-Host ("  Giữ lại: $UserData (khoá AI, suara, gói mẫu) + video đã dựng") }

if (-not $Yes -and -not $DryRun) {
  $a = Read-Host '  Gõ Y rồi Enter để hapus'
  if ($a -notmatch '^\s*[yY]') { Say 'info' 'Đã huỷ, không hapus gì.'; if ($PSCommandPath) { exit 0 } else { return } }
}

# 1. matikan server LumReels do launcher aktifkan (PID tulis ở server.pid), chỉ khi benar là node jalankan server/server.mjs
$procs = @()
$pidFile = Join-Path $BaseDir 'server.pid'
if (Test-Path -LiteralPath $pidFile) {
  try {
    $id = [int](Get-Content -LiteralPath $pidFile -TotalCount 1)
    $procs = @(Get-CimInstance Win32_Process -Filter "ProcessId=$id" | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'server[\/]server\.mjs' })
  } catch { }
}
foreach ($p in $procs) {
  if ($DryRun) { Say 'plan' "Sẽ matikan server LumReels (PID $($p.ProcessId))" }
  else { try { Stop-Process -Id $p.ProcessId -Force; Start-Sleep -Milliseconds 500; Say 'ok' "Đã matikan server LumReels (PID $($p.ProcessId))" } catch { Say 'fail' "Không matikan được PID $($p.ProcessId): $($_.Exception.Message)" } }
}

# 2. giữ video đã dựng
if (-not $Purge -and (Test-Path -LiteralPath $AppDir)) {
  $keep = @('jobs', 'edits') | ForEach-Object { Join-Path $AppDir $_ } | Where-Object { (Test-Path -LiteralPath $_) -and (Get-ChildItem -LiteralPath $_ -Force | Select-Object -First 1) }
  if ($keep) {
    $bk = Join-Path $UserData ('backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
    foreach ($k in $keep) {
      if ($DryRun) { Say 'plan' "Sẽ chuyển $k → $bk" }
      else {
        try {
          New-Item -ItemType Directory -Force -Path $bk | Out-Null
          Move-Item -LiteralPath $k -Destination $bk
          Say 'ok' "Đã giữ $(Split-Path -Leaf $k) ở $bk"
        } catch { Say 'fail' ("Không chuyển được $k sang $bk (" + $_.Exception.Message + '). Dừng hapus để không mất video.'); if ($PSCommandPath) { exit 1 } else { return } }
      }
    }
  }
}

# 3. shortcut + folder app
foreach ($l in $links) {
  if (Test-Path -LiteralPath $l) {
    if ($DryRun) { Say 'plan' "Sẽ hapus $l" } else { try { Remove-Item -LiteralPath $l -Force; Say 'ok' "Đã hapus $l" } catch { Say 'fail' "Không hapus được $l" } }
  }
}
if (Test-Path -LiteralPath $BaseDir) {
  if ($DryRun) { Say 'plan' "Sẽ hapus $BaseDir" }
  else {
    try { Remove-Item -LiteralPath $BaseDir -Recurse -Force; Say 'ok' "Đã hapus $BaseDir" }
    catch { Say 'fail' ("Chưa hapus hết $BaseDir (" + $_.Exception.Message + '). Tắt LumReels/browser đang buka file trong đó rồi jalankan ulang.') }
  }
} else { Say 'ok' 'Không còn folder app' }

# 4. data pengguna
if ($Purge -and -not $purgeWhy -and (Test-Path -LiteralPath $UserData)) {
  if ($DryRun) { Say 'plan' "Sẽ hapus $UserData" }
  else { try { Remove-Item -LiteralPath $UserData -Recurse -Force; Say 'ok' "Đã hapus $UserData" } catch { Say 'fail' ("Chưa hapus hết $UserData (" + $_.Exception.Message + ')') } }
}

Write-Host ''
Say 'info' 'Node, ffmpeg, Chrome, Git vẫn pertahankan. Gỡ trong Settings > Apps nếu không pakai nữa.'
$code = $(if ($script:Failed) { 1 } else { 0 })
if ($script:Failed) { Write-Host ("  Có $($script:Failed) langkah galat (lihat ✗ di atas).") -ForegroundColor Red }
if ($PSCommandPath) { exit $code }
