#!/usr/bin/env bash
# Kronometre API — curl örnekleri
# Kullanım: bash ornekler/curl-ornekleri.sh
# GitHub Pages (statik, salt okunur): KRONOMETRE_API=https://mrcbrbn5361.github.io bash ornekler/curl-ornekleri.sh
# (veya içindeki komutları tek tek çalıştırın)
set -euo pipefail
API="${KRONOMETRE_API:-http://127.0.0.1:8787}"

# Statik API'de uzantısız yol 404 dönerse .json kopyasını dene
get_durum() {
  local body
  body="$(curl -fsS "$API/api/durum" 2>/dev/null || true)"
  if [ -z "$body" ]; then
    body="$(curl -fsS "$API/api/durum.json")"
  fi
  printf '%s' "$body"
}

DURUM="$(get_durum)"

if printf '%s' "$DURUM" | grep -q '"mode": "static"'; then
  echo "== Statik API (GitHub Pages · salt okunur) =="
  printf '%s\n' "$DURUM"
  echo
  echo "== Canlı değerler (istemcide hesaplanır) =="
  if command -v python3 >/dev/null 2>&1; then
    printf '%s' "$DURUM" | python3 -c '
import json, sys, time
from datetime import datetime
v = json.load(sys.stdin)
ms = max(0, int(time.time() * 1000 - datetime.fromisoformat(v["startedAt"].replace("Z", "+00:00")).timestamp() * 1000))
ar = v.get("counterIntervalsMs") or {"TRY": 1000, "USD": 2000, "EUR": 3000, "GBP": 4000}
c = {k: ms // int(i) for k, i in ar.items()}
k = v.get("rates") or {}
try_c, usd_c, eur_c, gbp_c = c.get("TRY", 0), c.get("USD", 0), c.get("EUR", 0), c.get("GBP", 0)
t = try_c + usd_c*k.get("USD", 0) + eur_c*k.get("EUR", 0) + gbp_c*k.get("GBP", 0)
s = ms // 1000
print(f"{s//3600:02d}:{(s%3600)//60:02d}:{s%60:02d} | TRY={try_c} USD={usd_c} EUR={eur_c} GBP={gbp_c} | Toplam={t:.2f} TRY")
'
  else
    echo "(Canlı hesaplama için python3 gerekli; JSON içindeki startedAt ve counterIntervalsMs alanlarını kullanın.)"
  fi
  echo
  echo "== Kurlar =="
  curl -fsS "$API/api/kur.json" || curl -fsS "$API/api/kur"
  echo
  echo "Not: Statik API'de POST /api/sifirla, /api/durdur, /api/baslat ve /api/akis yoktur."
  exit 0
fi

echo "== Tam durum (JSON) =="
printf '%s\n' "$DURUM"
echo
echo "== Tam durum (düz metin) =="
curl -s "$API/api/durum?format=text"
echo
echo "== Sadece kronometre =="
curl -s "$API/api/kronometre?format=text"
echo
echo "== Canlı akış (5 saniye, düz metin) =="
curl -sN --max-time 5 "$API/api/akis?format=text&interval=1000" || true
