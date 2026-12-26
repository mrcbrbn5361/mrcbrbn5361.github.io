# Kronometre API ornegi - PowerShell
# Hem yerel dinamik API hem de GitHub Pages statik API'siyle calisir.
# Kullanim: powershell -File ornekler\powershell.ps1
#           powershell -File ornekler\powershell.ps1 -Izle
#           $env:KRONOMETRE_API = 'https://mrcbrbn5361.github.io'
param(
  [switch]$Izle,
  [string]$Api = $(if ($env:KRONOMETRE_API) { $env:KRONOMETRE_API } else { 'http://127.0.0.1:8787' })
)
$Api = $Api.TrimEnd('/')

function Get-Durum {
  try {
    return Invoke-RestMethod -Uri "$Api/api/durum" -TimeoutSec 5
  } catch {
    return Invoke-RestMethod -Uri "$Api/api/durum.json" -TimeoutSec 5
  }
}

try {
  do {
    $d = Get-Durum
    if ($d.mode -eq 'static') {
      $ms = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() - [DateTimeOffset]::Parse($d.startedAt).ToUnixTimeMilliseconds()
      if ($ms -lt 0) { $ms = 0 }
      $intervals = @{ TRY = 1000; USD = 2000; EUR = 3000; GBP = 4000 }
      if ($d.counterIntervalsMs) {
        foreach ($k in @('TRY', 'USD', 'EUR', 'GBP')) {
          $v = $d.counterIntervalsMs.$k
          if ($null -ne $v -and [int]$v -gt 0) { $intervals[$k] = [int]$v }
        }
      }
      $c = [pscustomobject]@{
        TRY = [math]::Floor($ms / $intervals.TRY)
        USD = [math]::Floor($ms / $intervals.USD)
        EUR = [math]::Floor($ms / $intervals.EUR)
        GBP = [math]::Floor($ms / $intervals.GBP)
      }
      $rates = $d.rates
      $toplam = [double]$c.TRY + [double]$c.USD * [double]$rates.USD + [double]$c.EUR * [double]$rates.EUR + [double]$c.GBP * [double]$rates.GBP
      $totalText = $toplam.ToString('0.00', [System.Globalization.CultureInfo]::InvariantCulture)
      $sec = [math]::Floor($ms / 1000)
      $formatted = '{0:00}:{1:00}:{2:00}' -f [math]::Floor($sec / 3600), [math]::Floor(($sec % 3600) / 60), ($sec % 60)
      $running = $true
    } else {
      $c = $d.counters
      $formatted = $d.formatted
      $totalText = $d.totalTRYText
      $running = $d.running
    }
    $durum = if ($running) { 'calisiyor' } else { 'duraklatildi' }
    "{0} | TRY={1} USD={2} EUR={3} GBP={4} | Toplam={5} TRY | {6}" -f $formatted, $c.TRY, $c.USD, $c.EUR, $c.GBP, $totalText, $durum
    if ($Izle) { Start-Sleep -Seconds 1 }
  } while ($Izle)
} catch {
  Write-Error "API'ye ulasilamadi ($Api): $($_.Exception.Message)"
  exit 1
}
