#!/usr/bin/env node
/**
 * GitHub Pages için statik (salt okunur) API dosyalarını üretir.
 *
 *   node scripts/build-static-api.mjs           → startedAt korunur, kurlar yenilenir
 *   node scripts/build-static-api.mjs --reset   → startedAt = şimdi (kronometreyi sıfırlar)
 *
 * Çıktılar: api/*.json, uzantısız kopyalar (api/durum vb.), api/index.html
 *
 * Not: GitHub Pages sunucu tarafı kod çalıştıramadığı için bu API salt okunurdur.
 * Kronometre/sayaç değerleri istemcide `startedAt` ve `counterIntervalsMs` ile hesaplanır.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  VERSION,
  COUNTER_INTERVALS,
  formatDuration,
  fetchRatesFromFreecurrencyapi,
} from '../server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const API_DIR = path.join(ROOT, 'api');
const BASE_URL = (process.env.STATIC_API_BASE_URL || 'https://mrcbrbn5361.github.io').replace(/\/+$/, '');

const FORMULA =
  'elapsedMs = Date.now() - Date.parse(startedAt); ' +
  'elapsedSeconds = Math.floor(elapsedMs / 1000); formatted = SS:DD:SS; ' +
  'counters[k] = Math.floor(elapsedMs / counterIntervalsMs[k]); ' +
  'totalTRY = counters.TRY + counters.USD*rates.USD + counters.EUR*rates.EUR + counters.GBP*rates.GBP';

function snapshotAt(intervals, rates, startedAt, nowMs) {
  const startedMs = Date.parse(startedAt);
  const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, Math.floor(nowMs - startedMs)) : 0;
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const counters = {};
  for (const [code, interval] of Object.entries(intervals)) {
    counters[code] = Math.floor(elapsedMs / interval);
  }
  const total =
    (counters.TRY || 0) +
    (counters.USD || 0) * (rates.USD || 0) +
    (counters.EUR || 0) * (rates.EUR || 0) +
    (counters.GBP || 0) * (rates.GBP || 0);
  const totalTRY = Math.round((total + Number.EPSILON) * 100) / 100;
  return {
    elapsedMs,
    elapsedSeconds,
    formatted: formatDuration(elapsedSeconds),
    counters,
    totalTRY,
    totalTRYText: total.toFixed(2),
  };
}

export function buildStaticPayloads({
  startedAt,
  rates,
  ratesSource = 'freecurrencyapi',
  ratesUpdatedAt = null,
  ratesError = null,
  now = Date.now(),
  version = VERSION,
  intervals = COUNTER_INTERVALS,
  baseUrl = BASE_URL,
} = {}) {
  const generatedAt = new Date(now).toISOString();
  const cleanRates = {
    USD: Number(rates?.USD) || 0,
    EUR: Number(rates?.EUR) || 0,
    GBP: Number(rates?.GBP) || 0,
  };
  const snap = snapshotAt(intervals, cleanRates, startedAt, now);
  const staticInfo = {
    api: 'kronometre-api',
    mode: 'static',
    static: true,
    version,
    aciklama:
      'GitHub Pages üzerinde çalışan salt okunur API. Güncel değerler startedAt ve counterIntervalsMs kullanılarak istemcide hesaplanır; aşağıdaki formatted/counters/totalTRY alanları generatedAt anındaki anlık görüntüdür.',
  };

  const durum = {
    ...staticInfo,
    running: true,
    startedAt,
    counterIntervalsMs: { ...intervals },
    rates: cleanRates,
    ratesSource,
    ratesUpdatedAt,
    ...(ratesError ? { ratesError } : {}),
    generatedAt,
    ...snap,
    formul: FORMULA,
  };

  const kronometre = {
    ...staticInfo,
    running: true,
    startedAt,
    counterIntervalsMs: { ...intervals },
    generatedAt,
    elapsedMs: snap.elapsedMs,
    elapsedSeconds: snap.elapsedSeconds,
    formatted: snap.formatted,
    formul: FORMULA,
  };

  const sayaclar = {
    ...staticInfo,
    running: true,
    startedAt,
    counterIntervalsMs: { ...intervals },
    rates: cleanRates,
    ratesSource,
    ratesUpdatedAt,
    ...(ratesError ? { ratesError } : {}),
    generatedAt,
    counters: snap.counters,
    totalTRY: snap.totalTRY,
    totalTRYText: snap.totalTRYText,
    formul: FORMULA,
  };

  const kur = {
    api: 'kronometre-api',
    mode: 'static',
    static: true,
    version,
    aciklama:
      'Statik API: kurlar son güncelleme anındaki değerlerdir. rates.USD = 1 USD kaç TRY; rates.EUR = 1 EUR kaç TRY; rates.GBP = 1 GBP kaç TRY',
    rates: cleanRates,
    ratesSource,
    ratesUpdatedAt,
    ...(ratesError ? { ratesError } : {}),
    generatedAt,
  };

  const saglik = {
    ok: true,
    api: 'kronometre-api',
    mode: 'static',
    static: true,
    version,
    startedAt,
    uptimeSeconds: snap.elapsedSeconds,
    generatedAt,
  };

  const endpoints = [
    { metot: 'GET', yol: '/api/durum.json', aciklama: 'Tam durum: startedAt, aralıklar, kurlar, anlık görüntü' },
    { metot: 'GET', yol: '/api/kronometre.json', aciklama: 'Kronometre: startedAt + aralıklar + anlık görüntü' },
    { metot: 'GET', yol: '/api/sayaclar.json', aciklama: 'Sayaçlar, kurlar, toplam + anlık görüntü' },
    { metot: 'GET', yol: '/api/kur.json', aciklama: 'Döviz kurları (TRY karşılığı)' },
    { metot: 'GET', yol: '/api/saglik.json', aciklama: 'Servis durumu' },
    { metot: 'GET', yol: '/api/index.json', aciklama: 'Bu doküman' },
  ];

  const indexJson = {
    api: 'kronometre-api',
    mode: 'static',
    static: true,
    version,
    aciklama:
      'GitHub Pages üzerinde çalışan salt okunur statik API. Sunucu yoktur; kronometre ve sayaçlar istemcide startedAt ve counterIntervalsMs ile hesaplanır. Uzantısız yollar da (ör. /api/durum) aynı dosyayı döndürür; kanonik yollar .json uzantılıdır.',
    saltOkunur: true,
    desteklenmeyenler: ['POST /api/sifirla', 'POST /api/durdur', 'POST /api/baslat', 'POST /api/kur/yenile', 'GET /api/akis (statik akış)'],
    formul: FORMULA,
    uclar: endpoints,
    ornekler: [
      `curl ${baseUrl}/api/durum.json`,
      `curl ${baseUrl}/api/kur.json`,
      `node cli.js izle --api ${baseUrl}`,
      `KRONOMETRE_API=${baseUrl} python ornekler/python.py --izle`,
    ],
  };

  const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`;
  const indexHtml = renderIndexHtml({ baseUrl, generatedAt, snap, rates: cleanRates, ratesUpdatedAt, startedAt });
  return {
    'durum.json': pretty(durum),
    'kronometre.json': pretty(kronometre),
    'sayaclar.json': pretty(sayaclar),
    'kur.json': pretty(kur),
    'saglik.json': pretty(saglik),
    'index.json': pretty(indexJson),
    'durum': pretty(durum),
    'kronometre': pretty(kronometre),
    'sayaclar': pretty(sayaclar),
    'kur': pretty(kur),
    'saglik': pretty(saglik),
    'index.html': indexHtml,
    _payload: durum,
  };
}

function escapeHtml(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderIndexHtml({ baseUrl, generatedAt, snap, rates, ratesUpdatedAt, startedAt }) {
  const rate = (value) => (Number(value) || 0).toFixed(4);
  return `<!DOCTYPE html>
<html lang="tr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Kronometre API (Statik · GitHub Pages)</title>
  <style>
    body { font-family: 'Segoe UI', Tahoma, sans-serif; background: #f0f0f0; color: #222; margin: 0; padding: 32px 16px; }
    main { max-width: 900px; margin: 0 auto; background: #fff; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,.08); padding: 24px 28px; }
    h1 { margin-top: 0; font-size: 1.6rem; }
    h2 { font-size: 1.15rem; margin-top: 28px; }
    code, pre { background: #f5f5f5; border-radius: 4px; }
    code { padding: 2px 5px; font-family: Consolas, Menlo, monospace; font-size: .92em; }
    pre { padding: 12px 14px; overflow-x: auto; font-family: Consolas, Menlo, monospace; font-size: .9rem; line-height: 1.45; }
    table { border-collapse: collapse; width: 100%; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #eee; }
    .note { background: #fff8e1; border-left: 4px solid #f0ad4e; padding: 10px 14px; border-radius: 4px; }
    a { color: #0366d6; }
    .muted { color: #666; font-size: .9rem; }
  </style>
</head>
<body>
<main>
  <h1>Kronometre API <span class="muted">(statik · GitHub Pages)</span></h1>
  <p>Bu API GitHub Pages üzerinde <strong>salt okunur</strong> çalışır. Sunucu kodu yoktur; kronometre ve sayaçlar <code>startedAt</code> ve <code>counterIntervalsMs</code> alanlarından istemcide hesaplanır.</p>
  <div class="note">Statik olduğu için <code>sifirla</code>, <code>durdur</code>, <code>baslat</code>, <code>kur/yenile</code> ve canlı <code>/api/akis</code> yoktur. Tam dinamik sürüm için depodaki <code>node server.js</code> kullanılabilir.</div>

  <h2>Uçlar</h2>
  <table>
    <tr><th>Yol</th><th>Açıklama</th></tr>
    <tr><td><a href="${baseUrl}/api/durum.json"><code>/api/durum.json</code></a></td><td>Tam durum + hesaplama alanları</td></tr>
    <tr><td><a href="${baseUrl}/api/kronometre.json"><code>/api/kronometre.json</code></a></td><td>Kronometre alanları</td></tr>
    <tr><td><a href="${baseUrl}/api/sayaclar.json"><code>/api/sayaclar.json</code></a></td><td>Sayaçlar, kurlar, toplam</td></tr>
    <tr><td><a href="${baseUrl}/api/kur.json"><code>/api/kur.json</code></a></td><td>Döviz kurları</td></tr>
    <tr><td><a href="${baseUrl}/api/saglik.json"><code>/api/saglik.json</code></a></td><td>Durum</td></tr>
    <tr><td><a href="${baseUrl}/api/index.json"><code>/api/index.json</code></a></td><td>Makine okunur doküman</td></tr>
  </table>
  <p class="muted">Uzantısız yollar da çalışır: <code>${baseUrl}/api/durum</code> gibi.</p>

  <h2>curl</h2>
<pre>curl ${baseUrl}/api/durum.json
curl ${baseUrl}/api/kur.json</pre>

  <h2>Hesaplama</h2>
<pre>elapsedMs = Date.now() - Date.parse(startedAt)
formatted = SS:DD:SS
counters[k] = floor(elapsedMs / counterIntervalsMs[k])
totalTRY = counters.TRY + counters.USD*rates.USD + counters.EUR*rates.EUR + counters.GBP*rates.GBP</pre>

  <h2>Terminal istemcisi</h2>
<pre>node cli.js izle --api ${baseUrl}
node cli.js durum --api ${baseUrl}
KRONOMETRE_API=${baseUrl} python ornekler/python.py --izle</pre>

  <h2>Son üretilen anlık görüntü</h2>
  <p class="muted">Üretim: ${escapeHtml(generatedAt)} · Başlangıç: ${escapeHtml(startedAt)} · Kurlar: ${escapeHtml(ratesUpdatedAt || '-')}</p>
<pre>Kronometre : ${escapeHtml(snap.formatted)} (${snap.elapsedSeconds} saniye)
Sayaçlar   : TRY=${snap.counters.TRY}  USD=${snap.counters.USD}  EUR=${snap.counters.EUR}  GBP=${snap.counters.GBP}
Kurlar     : 1 USD = ${rate(rates.USD)} TRY | 1 EUR = ${rate(rates.EUR)} TRY | 1 GBP = ${rate(rates.GBP)} TRY
Toplam     : ${escapeHtml(snap.totalTRYText)} TRY</pre>
</main>
</body>
</html>
`;
}

async function readExistingState(apiDir) {
  try {
    const raw = await readFile(path.join(apiDir, 'durum.json'), 'utf8');
    const data = JSON.parse(raw);
    return data && typeof data === 'object' ? data : null;
  } catch {
    return null;
  }
}

export async function generateStaticApi({
  reset = false,
  now = Date.now(),
  fetchRates = true,
  apiKey,
  fetchImpl,
  baseUrl = BASE_URL,
  apiDir = API_DIR,
} = {}) {
  const existing = await readExistingState(apiDir);
  let startedAt = existing?.startedAt;
  if (reset || !startedAt || !Number.isFinite(Date.parse(startedAt))) {
    startedAt = new Date(now).toISOString();
  }

  let rates = existing?.rates && Number(existing.rates.USD) > 0 ? existing.rates : { USD: 0, EUR: 0, GBP: 0 };
  let ratesSource = existing?.ratesSource || 'yok';
  let ratesUpdatedAt = existing?.ratesUpdatedAt || null;
  let ratesError = null;

  if (fetchRates && process.env.KRONOMETRE_KUR_KAPALI !== '1') {
    try {
      const fresh = await fetchRatesFromFreecurrencyapi({ apiKey, fetchImpl });
      rates = fresh;
      ratesSource = 'freecurrencyapi';
      ratesUpdatedAt = new Date(now).toISOString();
    } catch (error) {
      ratesError = error?.name === 'TimeoutError' ? 'Kur servisine zaman aşımı' : error?.message || String(error);
    }
  }

  const files = buildStaticPayloads({
    startedAt,
    rates,
    ratesSource,
    ratesUpdatedAt,
    ratesError,
    now,
    baseUrl,
  });

  await mkdir(apiDir, { recursive: true });
  const payload = files._payload;
  delete files._payload;
  for (const [name, content] of Object.entries(files)) {
    await writeFile(path.join(apiDir, name), content, 'utf8');
  }
  return { startedAt, rates, ratesSource, ratesUpdatedAt, ratesError, generatedAt: new Date(now).toISOString(), files: Object.keys(files), payload };
}

function isMainModule() {
  if (typeof import.meta.main === 'boolean') return import.meta.main;
  if (!process.argv[1]) return false;
  try {
    return pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const reset = process.argv.includes('--reset');
  generateStaticApi({ reset })
    .then((result) => {
      console.log('Statik API dosyaları güncellendi: api/');
      console.log(`  Başlangıç : ${result.startedAt}${reset ? ' (sıfırlandı)' : ''}`);
      console.log(`  Üretim    : ${result.generatedAt}`);
      console.log(`  Kurlar    : USD=${result.rates.USD} EUR=${result.rates.EUR} GBP=${result.rates.GBP} (${result.ratesSource})`);
      if (result.ratesError) console.warn(`  Kur uyarısı: ${result.ratesError}`);
      console.log(`  Dosyalar  : ${result.files.join(', ')}`);
    })
    .catch((error) => {
      console.error(`Statik API üretilemedi: ${error?.stack || error}`);
      process.exit(1);
    });
}
