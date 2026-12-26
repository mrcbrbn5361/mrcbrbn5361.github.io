#!/usr/bin/env node
// Kronometre API örneği — Node.js (yerleşik fetch, ek paket gerekmez)
// Hem yerel dinamik API hem de GitHub Pages statik API'siyle çalışır.
// Kullanım: node ornekler/node.mjs [--izle]
const API = (process.env.KRONOMETRE_API || 'http://127.0.0.1:8787').replace(/\/+$/, '');
const izle = process.argv.includes('--izle');

function staticHesapla(veri) {
  const ms = Math.max(0, Math.floor(Date.now() - Date.parse(veri.startedAt)));
  const intervals = veri.counterIntervalsMs || { TRY: 1000, USD: 2000, EUR: 3000, GBP: 4000 };
  const counters = {};
  for (const [code, interval] of Object.entries(intervals)) {
    counters[code] = Math.floor(ms / (Number(interval) || 1000));
  }
  const rates = veri.rates || {};
  const total =
    (counters.TRY || 0) +
    (counters.USD || 0) * (Number(rates.USD) || 0) +
    (counters.EUR || 0) * (Number(rates.EUR) || 0) +
    (counters.GBP || 0) * (Number(rates.GBP) || 0);
  const seconds = Math.floor(ms / 1000);
  const formatted = `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(
    Math.floor((seconds % 3600) / 60),
  ).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  return {
    ...veri,
    running: true,
    formatted,
    counters,
    totalTRYText: total.toFixed(2),
  };
}

async function durumAl() {
  let response = await fetch(`${API}/api/durum`);
  if (response.status === 404) response = await fetch(`${API}/api/durum.json`);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const veri = await response.json();
  return veri.mode === 'static' ? staticHesapla(veri) : veri;
}

function yaz(veri) {
  const c = veri.counters;
  const durum = veri.running ? 'çalışıyor' : 'duraklatıldı';
  console.log(
    `${veri.formatted} | TRY=${c.TRY ?? 0} USD=${c.USD ?? 0} EUR=${c.EUR ?? 0} GBP=${c.GBP ?? 0} | Toplam=${veri.totalTRYText} TRY | ${durum}`,
  );
}

async function main() {
  do {
    yaz(await durumAl());
    if (izle) await new Promise((resolve) => setTimeout(resolve, 1000));
  } while (izle);
}

main().catch((error) => {
  console.error(`API'ye ulaşılamadı (${API}): ${error.message}`);
  process.exit(1);
});
