# Records the MapleStory window (10 pictures a second, 90 s) with its brightness per picture, for tuning the map-change check.
param([int]$Seconds = 90, [int]$Fps = 10)
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Runtime.InteropServices;
public class W { [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, Ri, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }
"@
[W]::SetProcessDPIAware() | Out-Null
$p = Get-Process MapleStory -ErrorAction Stop | Select-Object -First 1
$ses = (Get-Date -Format "yyyyMMdd-HHmmss") + "_mapchange_window"
$dir = Join-Path $PSScriptRoot "..\data\buffwatch\recordings\$ses"; New-Item -ItemType Directory -Force $dir | Out-Null
$log = Join-Path $dir "log.csv"; "t_ms,luma,file" | Set-Content $log
$t0 = [Diagnostics.Stopwatch]::StartNew(); $k = 0
Write-Host "RECORDING MapleStory for $Seconds s - change maps a few times now (with buffs up)" -ForegroundColor Yellow
while ($t0.ElapsedMilliseconds -lt $Seconds * 1000) {
  $r = New-Object W+R; [W]::GetWindowRect($p.MainWindowHandle, [ref]$r) | Out-Null
  $w = $r.Ri - $r.L; $h = $r.B - $r.T
  if ($w -gt 50 -and $h -gt 50) {
    $bmp = New-Object Drawing.Bitmap $w, $h; $g = [Drawing.Graphics]::FromImage($bmp)
    $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size); $g.Dispose()
    $sum = 0; $n = 0
    for ($y = 0; $y -lt $h; $y += [int]($h / 18)) { for ($x = 0; $x -lt $w; $x += [int]($w / 32)) { $c = $bmp.GetPixel($x, $y); $sum += ($c.R + $c.G + $c.B) / 3; $n++ } }
    $t = $t0.ElapsedMilliseconds; $f = "f{0:D6}.jpg" -f $t
    if ($k % 2 -eq 0) { $bmp.Save((Join-Path $dir $f), [Drawing.Imaging.ImageFormat]::Jpeg) } else { $f = "" }
    "$t,$([int]($sum / $n)),$f" | Add-Content $log; $bmp.Dispose(); $k++
    Write-Progress -Activity "Recording MapleStory" -Status ("{0:N0} s left, luma {1}" -f ($Seconds - $t / 1000), [int]($sum / $n)) -PercentComplete ([math]::Min(100, $t / 10 / $Seconds))
  }
  $wait = [int](1000 / $Fps) - ($t0.ElapsedMilliseconds % [int](1000 / $Fps)); Start-Sleep -Milliseconds $wait
}
Write-Host "Saved $k looks to $dir" -ForegroundColor Green
