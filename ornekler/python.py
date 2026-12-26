#!/usr/bin/env python3
"""Kronometre API örneği — Python (sadece standart kütüphane).

Hem yerel dinamik API (node server.js) hem de GitHub Pages'teki statik API ile çalışır.
Statik modda değerler startedAt ve counterIntervalsMs kullanılarak istemcide hesaplanır.

Kullanım:
  python ornekler/python.py           # tek seferlik özet
  python ornekler/python.py --izle    # her saniye terminale yazar
  KRONOMETRE_API=https://mrcbrbn5361.github.io python ornekler/python.py
"""
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

API = os.environ.get("KRONOMETRE_API", "http://127.0.0.1:8787").rstrip("/")


def json_al(yol):
    with urllib.request.urlopen(f"{API}{yol}", timeout=5) as response:
        return json.load(response)


def iso_to_ms(metin):
    return datetime.fromisoformat(metin.replace("Z", "+00:00")).timestamp() * 1000


def durum():
    try:
        veri = json_al("/api/durum")
    except urllib.error.HTTPError as error:
        if error.code != 404:
            raise
        veri = json_al("/api/durum.json")

    if veri.get("mode") != "static":
        return veri

    ms = max(0, int(time.time() * 1000 - iso_to_ms(veri["startedAt"])))
    araliklar = veri.get("counterIntervalsMs") or {"TRY": 1000, "USD": 2000, "EUR": 3000, "GBP": 4000}
    sayaclar = {kod: ms // int(aralik) for kod, aralik in araliklar.items()}
    kurlar = veri.get("rates") or {}
    toplam = (
        sayaclar.get("TRY", 0)
        + sayaclar.get("USD", 0) * kurlar.get("USD", 0)
        + sayaclar.get("EUR", 0) * kurlar.get("EUR", 0)
        + sayaclar.get("GBP", 0) * kurlar.get("GBP", 0)
    )
    saniye = ms // 1000
    veri.update(
        {
            "running": True,
            "formatted": f"{saniye // 3600:02d}:{(saniye % 3600) // 60:02d}:{saniye % 60:02d}",
            "counters": sayaclar,
            "totalTRYText": f"{toplam:.2f}",
        }
    )
    return veri


def yaz(veri):
    c = veri["counters"]
    durum_metni = "çalışıyor" if veri["running"] else "duraklatıldı"
    print(
        f"{veri['formatted']} | TRY={c.get('TRY', 0)} USD={c.get('USD', 0)} EUR={c.get('EUR', 0)} GBP={c.get('GBP', 0)} "
        f"| Toplam={veri['totalTRYText']} TRY | {durum_metni}",
        flush=True,
    )


def main():
    izle = "--izle" in sys.argv
    try:
        if izle:
            while True:
                yaz(durum())
                time.sleep(1)
        else:
            yaz(durum())
    except urllib.error.URLError as error:
        print(f"API'ye ulaşılamadı ({API}): {error}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
