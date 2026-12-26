#!/usr/bin/env node
/**
 * Kronometre ve Sayaçlar — sıfır bağımlılıklı HTTP API sunucusu
 *
 * Çalıştırma:
 *   node server.js            (veya: npm start / bun server.js)
 *
 * Siteyi (index.html) ve /api altındaki REST uçlarını aynı porttan sunar.
 * Node.js >= 18 gerekir (yerleşik fetch kullanılır).
 */
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const VERSION = '1.0.0';
export const DEFAULT_PORT = 8787;
export const DEFAULT_HOST = '127.0.0.1';
export const COUNTER_INTERVALS = Object.freeze({
  TRY: 1000,
  USD: 2000,
  EUR: 3000,
  GBP: 4000,
});
export const RATE_REFRESH_MS = 5 * 60 * 1000;

const DEFAULT_FREECURRENCYAPI_KEY = 'fca_live_uZTLzbNjFW4nf1vEBzVyelJgy1AP6K8Vb869oJmj';

const CORS_HEADERS = Object.freeze({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept',
  'Access-Control-Max-Age': '86400',
});

const API_HEADERS = Object.freeze({
  'X-Kronometre-API': '1',
});

export function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${secs}`;
}

function countersAt(elapsedMs) {
  const result = {};
  for (const [code, interval] of Object.entries(COUNTER_INTERVALS)) {
    result[code] = Math.floor(elapsedMs / interval);
  }
  return result;
}

/**
 * Kronometre + sayaç + kur durumunu tutar.
 * Sayaçlar, sitedeki gibi geçen aktif süreden deterministik olarak hesaplanır:
 * TRY her 1 sn, USD her 2 sn, EUR her 3 sn, GBP her 4 sn artar.
 */
export function createKronometreState({ now = Date.now, autoStart = true } = {}) {
  let accumulatedMs = 0;
  let startedAt = autoStart ? now() : null;
  let running = Boolean(autoStart);

  let rates = { USD: 0, EUR: 0, GBP: 0 };
  let ratesSource = 'bekleniyor';
  let ratesUpdatedAt = null;
  let ratesError = null;

  const currentElapsedMs = (current = now()) => {
    const extra = running && startedAt !== null ? Math.max(0, current - startedAt) : 0;
    return Math.max(0, Math.floor(accumulatedMs + extra));
  };

  const ratesSnapshot = () => ({
    rates: { ...rates },
    ratesSource,
    ratesUpdatedAt,
    ...(ratesError ? { ratesError } : {}),
  });

  const snapshot = () => {
    const current = now();
    const ms = currentElapsedMs(current);
    const elapsedSeconds = Math.floor(ms / 1000);
    const counters = countersAt(ms);
    const total =
      counters.TRY +
      counters.USD * rates.USD +
      counters.EUR * rates.EUR +
      counters.GBP * rates.GBP;
    const totalTRY = Math.round((total + Number.EPSILON) * 100) / 100;

    return {
      api: 'kronometre-api',
      version: VERSION,
      running,
      elapsedMs: ms,
      elapsedSeconds,
      formatted: formatDuration(elapsedSeconds),
      counters,
      rates: { ...rates },
      ratesSource,
      ratesUpdatedAt,
      ...(ratesError ? { ratesError } : {}),
      totalTRY,
      totalTRYText: total.toFixed(2),
      serverTime: new Date(current).toISOString(),
    };
  };

  const timer = () => {
    const current = now();
    const ms = currentElapsedMs(current);
    const elapsedSeconds = Math.floor(ms / 1000);
    return {
      api: 'kronometre-api',
      running,
      elapsedMs: ms,
      elapsedSeconds,
      formatted: formatDuration(elapsedSeconds),
      serverTime: new Date(current).toISOString(),
    };
  };

  const pause = () => {
    if (running) {
      const current = now();
      accumulatedMs += Math.max(0, current - startedAt);
      running = false;
      startedAt = null;
    }
    return snapshot();
  };

  const start = () => {
    if (!running) {
      startedAt = now();
      running = true;
    }
    return snapshot();
  };

  const reset = () => {
    accumulatedMs = 0;
    startedAt = now();
    running = true;
    return snapshot();
  };

  const setRates = (nextRates, meta = {}) => {
    const clean = {};
    for (const code of ['USD', 'EUR', 'GBP']) {
      const value = Number(nextRates?.[code]);
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error(`Geçersiz kur: ${code}`);
      }
      clean[code] = value;
    }
    rates = clean;
    ratesSource = meta.source || 'freecurrencyapi';
    ratesUpdatedAt = meta.updatedAt || new Date(now()).toISOString();
    ratesError = null;
    return ratesSnapshot();
  };

  const setRatesError = (message) => {
    ratesError = String(message || 'Kur güncellenemedi');
    if (!ratesUpdatedAt) ratesSource = 'yok';
    return ratesSnapshot();
  };

  return {
    snapshot,
    timer,
    counters: () => countersAt(currentElapsedMs()),
    rates: ratesSnapshot,
    elapsedMs: () => currentElapsedMs(),
    pause,
    start,
    reset,
    setRates,
    setRatesError,
  };
}

/** freecurrencyapi'den 1 USD / 1 EUR / 1 GBP karşılığı TRY kurlarını çeker. */
export async function fetchRatesFromFreecurrencyapi({
  apiKey = process.env.FREECURRENCYAPI_KEY || DEFAULT_FREECURRENCYAPI_KEY,
  fetchImpl = fetch,
} = {}) {
  const fetchOne = async (base) => {
    const url = new URL('https://api.freecurrencyapi.com/v1/latest');
    url.searchParams.set('apikey', apiKey);
    url.searchParams.set('currencies', 'TRY');
    if (base) url.searchParams.set('base_currency', base);

    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`freecurrencyapi HTTP ${response.status}`);
    const payload = await response.json();
    const value = payload?.data?.TRY;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new Error('freecurrencyapi geçersiz yanıt döndürdü');
    }
    return value;
  };

  const [usd, eur, gbp] = await Promise.all([fetchOne(null), fetchOne('EUR'), fetchOne('GBP')]);
  return { USD: usd, EUR: eur, GBP: gbp };
}

function rateText(value) {
  return Number(value || 0).toFixed(4);
}

export function renderStateText(state) {
  const durum = state.running ? 'çalışıyor' : 'duraklatıldı';
  return (
    [
      `Kronometre : ${state.formatted} (${state.elapsedSeconds} saniye) - ${durum}`,
      `Sayaçlar   : TRY=${state.counters.TRY}  USD=${state.counters.USD}  EUR=${state.counters.EUR}  GBP=${state.counters.GBP}`,
      `Kurlar     : 1 USD = ${rateText(state.rates.USD)} TRY  |  1 EUR = ${rateText(state.rates.EUR)} TRY  |  1 GBP = ${rateText(state.rates.GBP)} TRY`,
      `Kur kaynağı: ${state.ratesSource}${state.ratesUpdatedAt ? ` (${state.ratesUpdatedAt})` : ''}`,
      `Toplam     : ${state.totalTRYText} TRY`,
    ].join('\n') + '\n'
  );
}

export function renderCountersText(state) {
  return (
    `Sayaçlar : TRY=${state.counters.TRY}  USD=${state.counters.USD}  EUR=${state.counters.EUR}  GBP=${state.counters.GBP}\n` +
    `Toplam   : ${state.totalTRYText} TRY\n`
  );
}

export function renderRatesText(state) {
  return (
    `1 USD = ${rateText(state.rates.USD)} TRY\n` +
    `1 EUR = ${rateText(state.rates.EUR)} TRY\n` +
    `1 GBP = ${rateText(state.rates.GBP)} TRY\n` +
    `Kaynak : ${state.ratesSource}${state.ratesUpdatedAt ? ` (${state.ratesUpdatedAt})` : ''}\n` +
    (state.ratesError ? `Hata   : ${state.ratesError}\n` : '')
  );
}

const ENDPOINTS = [
  { metot: 'GET', yol: '/api', aciklama: 'Bu doküman / uç listesi' },
  { metot: 'GET', yol: '/api/saglik', aciklama: 'Servis durumu (health check)' },
  { metot: 'GET', yol: '/api/durum', aciklama: 'Tam durum: kronometre, sayaçlar, kurlar, toplam' },
  { metot: 'GET', yol: '/api/kronometre', aciklama: 'Sadece kronometre bilgisi' },
  { metot: 'GET', yol: '/api/sayaclar', aciklama: 'Sayaçlar, kurlar ve toplam' },
  { metot: 'GET', yol: '/api/kur', aciklama: 'Güncel döviz kurları (TRY karşılığı)' },
  {
    metot: 'GET',
    yol: '/api/akis',
    aciklama:
      'Canlı akış: NDJSON (varsayılan), SSE (Accept: text/event-stream) veya ?format=text. Aralık: ?interval=1000 (100-60000 ms)',
  },
  { metot: 'POST', yol: '/api/sifirla', aciklama: 'Kronometre ve sayaçları sıfırla' },
  { metot: 'POST', yol: '/api/durdur', aciklama: 'Kronometre ve sayaçları duraklat' },
  { metot: 'POST', yol: '/api/baslat', aciklama: 'Duraklatılmışsa devam ettir' },
  { metot: 'POST', yol: '/api/kur/yenile', aciklama: 'Kurları hemen yenile' },
];

const ALIASES = {
  '/api/state': '/api/durum',
  '/api/stopwatch': '/api/kronometre',
  '/api/timer': '/api/kronometre',
  '/api/counters': '/api/sayaclar',
  '/api/rates': '/api/kur',
  '/api/stream': '/api/akis',
  '/api/health': '/api/saglik',
  '/api/reset': '/api/sifirla',
  '/api/pause': '/api/durdur',
  '/api/stop': '/api/durdur',
  '/api/start': '/api/baslat',
  '/api/resume': '/api/baslat',
  '/api/rates/refresh': '/api/kur/yenile',
  '/api/yenile': '/api/kur/yenile',
};

function buildInfoPayload(req, url) {
  const origin = `${url.protocol}//${req.headers.host || `${DEFAULT_HOST}:${DEFAULT_PORT}`}`;
  return {
    api: 'kronometre-api',
    version: VERSION,
    aciklama:
      'Kronometre ve Sayaçlar için HTTP API. Varsayılan çıktı JSON; ?format=text veya Accept: text/plain düz metin döndürür.',
    durum: 'Sunucu başladığında kronometre ve sayaçlar otomatik çalışır.',
    uclar: ENDPOINTS,
    takmaAdlar: ALIASES,
    ornekler: [
      `curl "${origin}/api/durum"`,
      `curl "${origin}/api/durum?format=text"`,
      `curl "${origin}/api/kronometre?format=text"`,
      `curl -N "${origin}/api/akis?format=text&interval=1000"`,
      `curl -N -H "Accept: text/event-stream" "${origin}/api/akis"`,
      `curl -X POST "${origin}/api/sifirla"`,
      `curl -X POST "${origin}/api/durdur"`,
      `curl -X POST "${origin}/api/baslat"`,
      `curl -X POST "${origin}/api/kur/yenile"`,
    ],
  };
}

function buildInfoText(info) {
  const lines = [`Kronometre API v${info.version}`, ''];
  for (const endpoint of info.uclar) {
    lines.push(`${endpoint.metot.padEnd(4)} ${endpoint.yol.padEnd(18)} ${endpoint.aciklama}`);
  }
  lines.push('', 'Örnekler:');
  for (const example of info.ornekler) lines.push(`  ${example}`);
  return lines.join('\n') + '\n';
}

export function createKronometreServer(options = {}) {
  const state = options.state || createKronometreState({ now: options.now });
  const now = options.now || Date.now;
  const silent = Boolean(options.silent);
  const enableRates = options.enableRates !== false;
  const refreshIntervalMs = options.refreshIntervalMs ?? RATE_REFRESH_MS;
  const apiKey = options.apiKey || process.env.FREECURRENCYAPI_KEY || DEFAULT_FREECURRENCYAPI_KEY;
  const fetchImpl = options.fetchImpl || fetch;

  const streams = new Set();
  let refreshing = null;
  let rateTimer = null;
  let startedAt = now();

  const refreshRates = () => {
    if (!enableRates || process.env.KRONOMETRE_KUR_KAPALI === '1') {
      return Promise.resolve(state.rates());
    }
    if (refreshing) return refreshing;
    refreshing = (async () => {
      try {
        const next = await fetchRatesFromFreecurrencyapi({ apiKey, fetchImpl });
        return state.setRates(next, {
          source: 'freecurrencyapi',
          updatedAt: new Date(now()).toISOString(),
        });
      } catch (error) {
        const message =
          error?.name === 'TimeoutError'
            ? 'Kur servisine zaman aşımı'
            : error?.message || String(error);
        state.setRatesError(message);
        if (!silent) console.error(`[kur] Güncellenemedi: ${message}`);
        throw error;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  };

  if (enableRates) {
    rateTimer = setInterval(() => {
      refreshRates().catch(() => {});
    }, refreshIntervalMs);
    if (typeof rateTimer.unref === 'function') rateTimer.unref();
    if (options.initialRates !== false && process.env.KRONOMETRE_KUR_KAPALI !== '1') {
      refreshRates().catch(() => {});
    }
  }

  const send = (req, res, status, headers, body) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
    res.writeHead(status, {
      ...CORS_HEADERS,
      ...API_HEADERS,
      'Content-Length': buf.length,
      ...headers,
    });
    if ((req.method || 'GET').toUpperCase() === 'HEAD') res.end();
    else res.end(buf);
  };

  const sendJson = (req, res, status, payload, extra = {}) => {
    const { pretty = true, headers = {} } = extra;
    const body = JSON.stringify(payload, null, pretty ? 2 : 0) + '\n';
    send(req, res, status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    }, body);
  };

  const sendText = (req, res, status, text, headers = {}) => {
    send(req, res, status, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...headers,
    }, text);
  };

  const methodNotAllowed = (req, res, allowed) => {
    sendJson(
      req,
      res,
      405,
      {
        api: 'kronometre-api',
        error: 'metot_desteklenmiyor',
        message: `Bu yol için desteklenen metot(lar): ${allowed}`,
        allowed: allowed.split(', '),
      },
      { headers: { Allow: allowed } },
    );
  };

  const startStream = (req, res, url) => {
    const accept = String(req.headers.accept || '').toLowerCase();
    const formatParam = String(url.searchParams.get('format') || url.searchParams.get('bicim') || '').toLowerCase();
    const sse = accept.includes('text/event-stream');
    const plain = !sse && ['text', 'txt', 'plain', 'metin'].includes(formatParam);
    const rawInterval = Number(url.searchParams.get('interval') || url.searchParams.get('aralik') || 1000);
    const interval = Number.isFinite(rawInterval)
      ? Math.min(60000, Math.max(100, Math.round(rawInterval)))
      : 1000;

    const contentType = sse
      ? 'text/event-stream; charset=utf-8'
      : plain
        ? 'text/plain; charset=utf-8'
        : 'application/x-ndjson; charset=utf-8';

    res.writeHead(200, {
      ...CORS_HEADERS,
      ...API_HEADERS,
      'Content-Type': contentType,
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    let closed = false;
    let timer = null;

    const stop = () => {
      if (closed) return;
      closed = true;
      if (timer) clearInterval(timer);
      streams.delete(stop);
      try {
        res.end();
      } catch {
        // bağlantı zaten kapanmış olabilir
      }
    };

    const writeSnapshot = (snap) => {
      if (closed) return;
      try {
        if (sse) {
          res.write(`event: durum\ndata: ${JSON.stringify(snap)}\n\n`);
        } else if (plain) {
          res.write(
            `${snap.formatted} | TRY=${snap.counters.TRY} USD=${snap.counters.USD} EUR=${snap.counters.EUR} GBP=${snap.counters.GBP} | Toplam=${snap.totalTRYText} TRY\n`,
          );
        } else {
          res.write(`${JSON.stringify(snap)}\n`);
        }
      } catch {
        stop();
      }
    };

    timer = setInterval(() => writeSnapshot(state.snapshot()), interval);
    streams.add(stop);
    res.on('close', stop);
    res.on('error', stop);
    writeSnapshot(state.snapshot());
  };

  const server = http.createServer(async (req, res) => {
    try {
      const method = (req.method || 'GET').toUpperCase();

      if (method === 'OPTIONS') {
        res.writeHead(204, { ...CORS_HEADERS, ...API_HEADERS, 'Content-Length': '0' });
        res.end();
        return;
      }

      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      let pathname = url.pathname.replace(/\/+$/, '') || '/';
      try {
        pathname = decodeURIComponent(pathname);
      } catch {
        // bozuk yüzde kodlaması: ham haliyle devam et
      }
      const resolvedPath = ALIASES[pathname] || pathname;

      // --- Statik site ---
      if (resolvedPath === '/' || resolvedPath === '/index.html') {
        if (method !== 'GET' && method !== 'HEAD') {
          methodNotAllowed(req, res, 'GET, HEAD');
          return;
        }
        try {
          const html = await readFile(path.join(__dirname, 'index.html'));
          send(req, res, 200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Cache-Control': 'no-cache',
          }, html);
        } catch {
          sendText(req, res, 500, 'index.html okunamadı\n');
        }
        return;
      }

      if (!resolvedPath.startsWith('/api')) {
        sendJson(req, res, 404, {
          api: 'kronometre-api',
          error: 'bulunamadi',
          message: `Bilinmeyen yol: ${pathname}`,
        });
        return;
      }

      const formatParam = String(url.searchParams.get('format') || url.searchParams.get('bicim') || '').toLowerCase();
      const accept = String(req.headers.accept || '').toLowerCase();
      const wantsText =
        ['text', 'txt', 'plain', 'metin'].includes(formatParam) ||
        (accept.includes('text/plain') && !accept.includes('application/json'));

      // --- Canlı akış ---
      if (resolvedPath === '/api/akis') {
        if (method !== 'GET') {
          methodNotAllowed(req, res, 'GET');
          return;
        }
        startStream(req, res, url);
        return;
      }

      // --- GET uçları ---
      const isGetRoute = new Set([
        '/api',
        '/api/saglik',
        '/api/durum',
        '/api/kronometre',
        '/api/sayaclar',
        '/api/kur',
      ]).has(resolvedPath);

      const isPostRoute = new Set([
        '/api/sifirla',
        '/api/durdur',
        '/api/baslat',
        '/api/kur/yenile',
      ]).has(resolvedPath);

      if (isGetRoute) {
        if (method !== 'GET' && method !== 'HEAD') {
          methodNotAllowed(req, res, 'GET, HEAD');
          return;
        }

        if (resolvedPath === '/api') {
          const info = buildInfoPayload(req, url);
          if (wantsText) sendText(req, res, 200, buildInfoText(info));
          else sendJson(req, res, 200, info);
          return;
        }

        if (resolvedPath === '/api/saglik') {
          const health = {
            ok: true,
            api: 'kronometre-api',
            version: VERSION,
            uptimeSeconds: Math.floor((now() - startedAt) / 1000),
            serverTime: new Date(now()).toISOString(),
          };
          if (wantsText) sendText(req, res, 200, 'ok\n');
          else sendJson(req, res, 200, health);
          return;
        }

        if (resolvedPath === '/api/durum') {
          const snap = state.snapshot();
          if (wantsText) sendText(req, res, 200, renderStateText(snap));
          else sendJson(req, res, 200, snap);
          return;
        }

        if (resolvedPath === '/api/kronometre') {
          const timer = state.timer();
          if (wantsText) sendText(req, res, 200, `${timer.formatted}\n`);
          else sendJson(req, res, 200, timer);
          return;
        }

        if (resolvedPath === '/api/sayaclar') {
          const snap = state.snapshot();
          const payload = {
            api: 'kronometre-api',
            running: snap.running,
            counters: snap.counters,
            rates: snap.rates,
            ratesSource: snap.ratesSource,
            ratesUpdatedAt: snap.ratesUpdatedAt,
            ...(snap.ratesError ? { ratesError: snap.ratesError } : {}),
            totalTRY: snap.totalTRY,
            totalTRYText: snap.totalTRYText,
            serverTime: snap.serverTime,
          };
          if (wantsText) sendText(req, res, 200, renderCountersText(snap));
          else sendJson(req, res, 200, payload);
          return;
        }

        if (resolvedPath === '/api/kur') {
          const snap = state.snapshot();
          const payload = {
            api: 'kronometre-api',
            aciklama: 'rates.USD = 1 USD kaç TRY; rates.EUR = 1 EUR kaç TRY; rates.GBP = 1 GBP kaç TRY',
            rates: snap.rates,
            ratesSource: snap.ratesSource,
            ratesUpdatedAt: snap.ratesUpdatedAt,
            ...(snap.ratesError ? { ratesError: snap.ratesError } : {}),
            serverTime: snap.serverTime,
          };
          if (wantsText) sendText(req, res, 200, renderRatesText(snap));
          else sendJson(req, res, 200, payload);
          return;
        }
      }

      // --- POST uçları ---
      if (isPostRoute) {
        if (method !== 'POST') {
          methodNotAllowed(req, res, 'POST');
          return;
        }
        req.resume(); // gövde varsa boşalt

        if (resolvedPath === '/api/sifirla') {
          const snap = state.reset();
          if (wantsText) sendText(req, res, 200, renderStateText(snap));
          else sendJson(req, res, 200, snap);
          return;
        }

        if (resolvedPath === '/api/durdur') {
          const snap = state.pause();
          if (wantsText) sendText(req, res, 200, renderStateText(snap));
          else sendJson(req, res, 200, snap);
          return;
        }

        if (resolvedPath === '/api/baslat') {
          const snap = state.start();
          if (wantsText) sendText(req, res, 200, renderStateText(snap));
          else sendJson(req, res, 200, snap);
          return;
        }

        if (resolvedPath === '/api/kur/yenile') {
          try {
            await refreshRates();
            const snap = state.snapshot();
            const payload = {
              api: 'kronometre-api',
              aciklama: 'rates.USD = 1 USD kaç TRY; rates.EUR = 1 EUR kaç TRY; rates.GBP = 1 GBP kaç TRY',
              rates: snap.rates,
              ratesSource: snap.ratesSource,
              ratesUpdatedAt: snap.ratesUpdatedAt,
              serverTime: snap.serverTime,
            };
            if (wantsText) sendText(req, res, 200, renderRatesText(snap));
            else sendJson(req, res, 200, payload);
          } catch (error) {
            const snap = state.snapshot();
            const message = error?.message || String(error);
            if (wantsText) {
              sendText(req, res, 502, `Kur güncellenemedi: ${message}\n`, {
                'X-Kronometre-Hata': 'kur_guncellenemedi',
              });
            } else {
              sendJson(req, res, 502, {
                api: 'kronometre-api',
                error: 'kur_guncellenemedi',
                message,
                rates: snap.rates,
                ratesSource: snap.ratesSource,
                ratesUpdatedAt: snap.ratesUpdatedAt,
              });
            }
          }
          return;
        }
      }

      sendJson(req, res, 404, {
        api: 'kronometre-api',
        error: 'bulunamadi',
        message: `Bilinmeyen API yolu: ${pathname}`,
        dokuman: '/api',
      });
    } catch (error) {
      if (!res.headersSent) {
        sendJson(req, res, 500, {
          api: 'kronometre-api',
          error: 'sunucu_hatasi',
          message: error?.message || String(error),
        });
      } else {
        try {
          res.end();
        } catch {
          // yoksay
        }
      }
    }
  });

  const closeStreams = () => {
    for (const stop of [...streams]) stop();
  };

  server.on('close', () => {
    if (rateTimer) clearInterval(rateTimer);
    closeStreams();
  });

  return { server, state, refreshRates, closeStreams, streams };
}

export async function startServer(options = {}) {
  const cloudEnvironment = Boolean(
    process.env.RENDER ||
      process.env.RAILWAY_ENVIRONMENT ||
      process.env.FLY_APP_NAME ||
      process.env.DYNO ||
      process.env.KOYEB_SERVICE_NAME,
  );
  const host = options.host || process.env.HOST || (cloudEnvironment ? '0.0.0.0' : DEFAULT_HOST);
  const port = options.port ?? Number(process.env.PORT || DEFAULT_PORT);
  const instance = createKronometreServer(options);

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      instance.server.off('listening', onListening);
      reject(error);
    };
    const onListening = () => {
      instance.server.off('error', onError);
      resolve();
    };
    instance.server.once('error', onError);
    instance.server.once('listening', onListening);
    instance.server.listen(port, host);
  });

  const address = instance.server.address();
  const actualPort = address && typeof address === 'object' ? address.port : port;
  const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host;
  const formattedHost = displayHost.includes(':') && !displayHost.startsWith('[') ? `[${displayHost}]` : displayHost;
  const url = `http://${formattedHost}:${actualPort}`;

  const close = async () => {
    instance.closeStreams();
    await new Promise((resolve) => {
      instance.server.close(() => resolve());
      if (typeof instance.server.closeAllConnections === 'function') {
        instance.server.closeAllConnections();
      }
    });
  };

  if (!options.silent) {
    console.log(`Kronometre API çalışıyor: ${url}`);
    console.log(`  Site       : ${url}/`);
    console.log(`  API kökü   : ${url}/api`);
    console.log(`  Düz metin  : curl "${url}/api/durum?format=text"`);
    console.log(`  Canlı akış : curl -N "${url}/api/akis?format=text"`);
    const cliArgs = url === `http://${DEFAULT_HOST}:${DEFAULT_PORT}` ? '' : ` --api ${url}`;
    console.log(`  Terminal   : node cli.js izle${cliArgs}`);
  }

  return { ...instance, host, port: actualPort, url, close };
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
  startServer()
    .then((server) => {
      const shutdown = async () => {
        try {
          await server.close();
        } finally {
          process.exit(0);
        }
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((error) => {
      console.error(`Sunucu başlatılamadı: ${error.message}`);
      process.exit(1);
    });
}
