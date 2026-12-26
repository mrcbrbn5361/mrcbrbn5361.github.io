#!/usr/bin/env node
/**
 * Kronometre API — terminal istemcisi (sıfır bağımlılık, Node.js >= 18)
 *
 * Kullanım:
 *   node cli.js              → canlı terminal ekranı (izle)
 *   node cli.js durum        → tek seferlik özet
 *   node cli.js sunucu       → API + site sunucusunu başlat
 *   node cli.js yardim       → tüm komutlar
 */
const ANSI = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
};
const colorEnabled = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const paint = (code, value) => (colorEnabled ? `${code}${value}${ANSI.reset}` : String(value));
const bold = (s) => paint(ANSI.bold, s);
const dim = (s) => paint(ANSI.dim, s);
const red = (s) => paint(ANSI.red, s);
const green = (s) => paint(ANSI.green, s);
const yellow = (s) => paint(ANSI.yellow, s);
const cyan = (s) => paint(ANSI.cyan, s);

// Çıktı bir boru hattına (ör. `| Select-Object -First 1`, `| head`) bağlanıp
// karşı taraf kapanınca EPIPE hatası yerine sessizce çık.
process.stdout.on('error', (error) => {
  if (error?.code === 'EPIPE') process.exit(0);
  throw error;
});

const fmtMoney = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtRate = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });

const HELP = `
${bold('Kronometre API — terminal istemcisi')}

${bold('Kullanım')}
  node cli.js [komut] [seçenekler]

${bold('Komutlar')}
  izle, watch        Canlı terminal ekranı (varsayılan)
  durum, status      Tek seferlik özet
  json               Ham JSON çıktısı (/api/durum)
  kronometre         Sadece kronometre
  sayaclar           Sayaçlar ve toplam
  kur                Döviz kurları
  baslat             Duraklatılmışsa devam ettir
  durdur             Duraklat
  sifirla            Sıfırla
  yenile             Kurları hemen yenile
  api, docs          API uç listesi
  saglik, health     Servis durumu
  sunucu, server     API + site sunucusunu başlat (node server.js ile aynı)
  yardim, help       Bu yardım

${bold('Seçenekler')}
  --api <adres>      API adresi (varsayılan: http://127.0.0.1:8787)
                     KRONOMETRE_API ortam değişkeni de kullanılabilir
  --aralik <ms>      izle yenileme aralığı (varsayılan 1000, 100-60000)
  --port <no>        sunucu komutu için port (varsayılan 8787)
  --json             Çıktıyı ham JSON olarak ver
  -h, --yardim       Bu yardım

${bold('Örnekler')}
  node cli.js
  node cli.js izle --aralik 500
  node cli.js durum
  node cli.js --api http://127.0.0.1:8787 json
  node cli.js sifirla
  node cli.js sunucu --port 9000
  node cli.js izle --api https://mrcbrbn5361.github.io   # statik GitHub Pages API'si
`.trimStart();

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--api' || arg === '-a') {
      opts.api = argv[++i];
    } else if (arg.startsWith('--api=')) {
      opts.api = arg.slice('--api='.length);
    } else if (arg === '--aralik' || arg === '--interval') {
      opts.aralik = Number(argv[++i]);
    } else if (arg.startsWith('--aralik=') || arg.startsWith('--interval=')) {
      opts.aralik = Number(arg.slice(arg.indexOf('=') + 1));
    } else if (arg === '--port' || arg === '-p') {
      opts.port = Number(argv[++i]);
    } else if (arg.startsWith('--port=')) {
      opts.port = Number(arg.slice('--port='.length));
    } else if (arg === '--host') {
      opts.host = argv[++i];
    } else if (arg.startsWith('--host=')) {
      opts.host = arg.slice('--host='.length);
    } else if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--yardim' || arg === '--help' || arg === '-h') {
      opts.help = true;
    } else if (arg.startsWith('-')) {
      throw new Error(`Bilinmeyen seçenek: ${arg}`);
    } else {
      opts._.push(arg);
    }
  }
  return opts;
}

function normalizeBaseUrl(input) {
  let value = String(input || 'http://127.0.0.1:8787').trim();
  if (!/^https?:\/\//i.test(value)) value = `http://${value}`;
  const url = new URL(value);
  return url.href.replace(/\/+$/, '');
}

function formatTime(iso) {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  return date.toLocaleTimeString('tr-TR', { hour12: false });
}

function formatDurationLocal(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = String(Math.floor(seconds / 3600)).padStart(2, '0');
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, '0');
  const secs = String(seconds % 60).padStart(2, '0');
  return `${hours}:${minutes}:${secs}`;
}

function isStaticPayload(data) {
  return Boolean(data && typeof data === 'object' && (data.mode === 'static' || data.static === true));
}

/** GitHub Pages statik API yanıtından güncel (istemcide hesaplanmış) durum üretir. */
function computeStaticState(payload, nowMs = Date.now()) {
  const startedMs = Date.parse(payload?.startedAt);
  const elapsedMs = Number.isFinite(startedMs) ? Math.max(0, Math.floor(nowMs - startedMs)) : 0;
  const intervals = payload?.counterIntervalsMs || { TRY: 1000, USD: 2000, EUR: 3000, GBP: 4000 };
  const counters = {};
  for (const [code, interval] of Object.entries(intervals)) {
    counters[code] = Math.floor(elapsedMs / (Number(interval) || 1000));
  }
  const rawRates = payload?.rates || {};
  const rates = {
    USD: Number(rawRates.USD) || 0,
    EUR: Number(rawRates.EUR) || 0,
    GBP: Number(rawRates.GBP) || 0,
  };
  const total =
    (counters.TRY || 0) +
    (counters.USD || 0) * rates.USD +
    (counters.EUR || 0) * rates.EUR +
    (counters.GBP || 0) * rates.GBP;
  const totalTRY = Math.round((total + Number.EPSILON) * 100) / 100;
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  return {
    api: 'kronometre-api',
    version: payload?.version || '1.0.0',
    mode: 'static',
    static: true,
    running: true,
    startedAt: payload?.startedAt || null,
    elapsedMs,
    elapsedSeconds,
    formatted: formatDurationLocal(elapsedSeconds),
    counters,
    rates,
    ratesSource: payload?.ratesSource || 'statik',
    ratesUpdatedAt: payload?.ratesUpdatedAt || null,
    ...(payload?.ratesError ? { ratesError: payload.ratesError } : {}),
    totalTRY,
    totalTRYText: total.toFixed(2),
    serverTime: new Date(nowMs).toISOString(),
    generatedAt: payload?.generatedAt || null,
  };
}

async function apiRequestOnce(baseUrl, pathname, { method = 'GET', timeoutMs = 6000 } = {}) {
  const url = `${baseUrl}${pathname}`;
  const response = await fetch(url, {
    method,
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await response.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    // JSON olmayan yanıt
  }
  if (!response.ok) {
    const error = new Error(data?.message || `HTTP ${response.status}`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return { data, text, response };
}

async function apiRequest(baseUrl, pathname, { method = 'GET', timeoutMs = 6000, fallbackJson = true } = {}) {
  try {
    return await apiRequestOnce(baseUrl, pathname, { method, timeoutMs });
  } catch (error) {
    // Statik GitHub Pages'te uzantısız yollar çalışmazsa .json kopyasını dene
    if (
      fallbackJson &&
      method === 'GET' &&
      error?.status === 404 &&
      !pathname.endsWith('.json') &&
      pathname !== '/api'
    ) {
      return apiRequestOnce(baseUrl, `${pathname}.json`, { method, timeoutMs });
    }
    throw error;
  }
}

async function probeApi(baseUrl) {
  const { data } = await apiRequest(baseUrl, '/api/durum');
  if (!data || typeof data !== 'object') {
    throw Object.assign(new Error('Geçersiz API yanıtı'), { status: 502 });
  }
  return data;
}

async function fetchStateSnapshot(baseUrl) {
  const raw = await probeApi(baseUrl);
  return isStaticPayload(raw) ? computeStaticState(raw) : raw;
}

function printConnectionError(error, baseUrl) {
  const reason = error?.cause?.code || error?.code || error?.message || String(error);
  console.error(red(`API'ye ulaşılamadı: ${baseUrl}`));
  console.error(dim(`Sebep: ${reason}`));
  console.error(yellow('Sunucuyu başlatmak için: node cli.js sunucu   (veya: npm start)'));
  console.error(dim('Farklı adres için: --api http://127.0.0.1:8787 veya KRONOMETRE_API ortam değişkeni'));
}

function statusLabel(snap) {
  return snap.running ? green('● çalışıyor') : yellow('● duraklatıldı');
}

function renderDurum(snap, baseUrl) {
  const lines = [
    `${bold('Kronometre')} : ${cyan(snap.formatted)}  (${snap.elapsedSeconds} saniye)  ${statusLabel(snap)}`,
    `${bold('Sayaçlar')}   : TRY=${snap.counters.TRY}  USD=${snap.counters.USD}  EUR=${snap.counters.EUR}  GBP=${snap.counters.GBP}`,
    `${bold('Kurlar')}     : 1 USD = ${fmtRate.format(snap.rates.USD)} ₺  |  1 EUR = ${fmtRate.format(snap.rates.EUR)} ₺  |  1 GBP = ${fmtRate.format(snap.rates.GBP)} ₺`,
    `${bold('Toplam')}     : ${bold(fmtMoney.format(snap.totalTRY))} ₺`,
    `${dim('Kur kaynağı')} : ${snap.ratesSource || '-'}${snap.ratesUpdatedAt ? ` (${formatTime(snap.ratesUpdatedAt)})` : ''}`,
  ];
  if (snap.ratesError) lines.push(`${yellow('Kur uyarısı')} : ${snap.ratesError}`);
  if (snap.mode === 'static') lines.push(`${dim('Mod')}        : statik (salt okunur · GitHub Pages)`);
  lines.push(`${dim('API')}        : ${baseUrl}`);
  return lines.join('\n') + '\n';
}

function renderFrame(snap, baseUrl) {
  const line = '─'.repeat(54);
  const lines = [
    bold('KRONOMETRE VE SAYAÇLAR') + dim(' · canlı terminal'),
    line,
    `  Kronometre    ${cyan(snap.formatted)}   ${statusLabel(snap)}`,
    line,
    `  TRY sayacı    ${snap.counters.TRY}`,
    `  USD sayacı    ${snap.counters.USD}`,
    `  EUR sayacı    ${snap.counters.EUR}`,
    `  GBP sayacı    ${snap.counters.GBP}`,
    line,
    `  1 USD = ${fmtRate.format(snap.rates.USD)} ₺`,
    `  1 EUR = ${fmtRate.format(snap.rates.EUR)} ₺`,
    `  1 GBP = ${fmtRate.format(snap.rates.GBP)} ₺`,
    `  ${bold('Toplam')}        ${bold(fmtMoney.format(snap.totalTRY))} ₺`,
    line,
    dim(`  API: ${baseUrl}${snap.mode === 'static' ? ' · statik' : ''}`),
    dim(`  Kur: ${snap.ratesSource || '-'}${snap.ratesUpdatedAt ? ` · ${formatTime(snap.ratesUpdatedAt)}` : ''}${snap.ratesError ? ` · uyarı: ${snap.ratesError}` : ''}`),
    dim('  Çıkmak için Ctrl+C'),
  ];
  return lines.join('\n') + '\n';
}

function renderStreamLine(snap) {
  return `${snap.formatted} | TRY=${snap.counters.TRY} USD=${snap.counters.USD} EUR=${snap.counters.EUR} GBP=${snap.counters.GBP} | Toplam=${snap.totalTRYText} TRY | ${snap.running ? 'çalışıyor' : 'duraklatıldı'}`;
}

function renderKronometre(data) {
  const status = data.running ? green('● çalışıyor') : yellow('● duraklatıldı');
  return `${bold('Kronometre')} : ${cyan(data.formatted)}  (${data.elapsedSeconds} saniye)  ${status}\n`;
}

function renderSayaclar(data) {
  return (
    `${bold('Sayaçlar')} : TRY=${data.counters.TRY}  USD=${data.counters.USD}  EUR=${data.counters.EUR}  GBP=${data.counters.GBP}\n` +
    `${bold('Toplam')}   : ${bold(fmtMoney.format(data.totalTRY))} ₺\n`
  );
}

function renderKur(data) {
  const lines = [
    `${bold('Kurlar')} (kaynak: ${data.ratesSource || '-'}${data.ratesUpdatedAt ? `, güncelleme: ${formatTime(data.ratesUpdatedAt)}` : ''})`,
    `  1 USD = ${fmtRate.format(data.rates.USD)} ₺`,
    `  1 EUR = ${fmtRate.format(data.rates.EUR)} ₺`,
    `  1 GBP = ${fmtRate.format(data.rates.GBP)} ₺`,
  ];
  if (data.ratesError) lines.push(`  ${yellow('Uyarı')}: ${data.ratesError}`);
  return lines.join('\n') + '\n';
}

function renderInfo(info) {
  const lines = [`${bold('Kronometre API')} v${info.version}`, ''];
  for (const endpoint of info.uclar) {
    lines.push(`${endpoint.metot.padEnd(4)} ${endpoint.yol.padEnd(18)} ${endpoint.aciklama}`);
  }
  if (Array.isArray(info.ornekler) && info.ornekler.length) {
    lines.push('', bold('Örnekler'));
    for (const example of info.ornekler) lines.push(`  ${example}`);
  }
  return lines.join('\n') + '\n';
}

async function komutIzle(baseUrl, opts) {
  let interval = Number.isFinite(opts.aralik) ? opts.aralik : 1000;
  interval = Math.min(60000, Math.max(100, Math.round(interval)));
  const controller = new AbortController();
  const isTTY = Boolean(process.stdout.isTTY) && !opts.json;
  let hiddenCursor = false;

  const restoreCursor = () => {
    if (hiddenCursor) {
      process.stdout.write('\x1b[?25h');
      hiddenCursor = false;
    }
  };

  const onSigint = () => {
    restoreCursor();
    controller.abort();
  };
  process.once('SIGINT', onSigint);
  process.once('SIGTERM', onSigint);
  const onExit = () => restoreCursor();
  process.on('exit', onExit);

  try {
    const response = await fetch(`${baseUrl}/api/akis?interval=${interval}`, {
      headers: { accept: 'application/x-ndjson' },
      signal: controller.signal,
    });
    if (!response.ok || !response.body) {
      const text = await response.text().catch(() => '');
      throw Object.assign(new Error(text || `HTTP ${response.status}`), { status: response.status });
    }

    if (isTTY && !hiddenCursor) {
      process.stdout.write('\x1b[?25l');
      hiddenCursor = true;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let frameCount = 0;

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let newlineIndex;
      while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newlineIndex).trim();
        buffer = buffer.slice(newlineIndex + 1);
        if (!line) continue;
        let snap;
        try {
          snap = JSON.parse(line);
        } catch {
          continue;
        }
        if (opts.json) {
          process.stdout.write(`${JSON.stringify(snap)}\n`);
        } else if (isTTY) {
          process.stdout.write(`\x1b[H\x1b[2J${renderFrame(snap, baseUrl)}`);
          frameCount += 1;
        } else {
          process.stdout.write(`${renderStreamLine(snap)}\n`);
        }
      }
    }

    restoreCursor();
    if (!controller.signal.aborted) {
      console.error(yellow('Akış sona erdi.'));
    }
    return 0;
  } catch (error) {
    restoreCursor();
    if (controller.signal.aborted || error?.name === 'AbortError') return 0;
    if (error?.status) {
      console.error(red(`API hatası (HTTP ${error.status}): ${error.message}`));
      return 1;
    }
    printConnectionError(error, baseUrl);
    return 1;
  } finally {
    process.off('SIGINT', onSigint);
    process.off('SIGTERM', onSigint);
    process.off('exit', onExit);
  }
}

async function komutIzleStatik(baseUrl, opts, initialPayload) {
  let interval = Number.isFinite(opts.aralik) ? opts.aralik : 1000;
  interval = Math.min(60000, Math.max(100, Math.round(interval)));
  const isTTY = Boolean(process.stdout.isTTY) && !opts.json;
  let payload = initialPayload;
  let hiddenCursor = false;

  const restoreCursor = () => {
    if (hiddenCursor) {
      process.stdout.write('\x1b[?25h');
      hiddenCursor = false;
    }
  };
  if (isTTY) {
    process.stdout.write('\x1b[?25l');
    hiddenCursor = true;
  }

  return new Promise((resolve) => {
    let tickCount = 0;
    const draw = () => {
      const snap = computeStaticState(payload, Date.now());
      if (opts.json) {
        process.stdout.write(`${JSON.stringify(snap)}\n`);
      } else if (isTTY) {
        process.stdout.write(`\x1b[H\x1b[2J${renderFrame(snap, baseUrl)}`);
      } else {
        process.stdout.write(`${renderStreamLine(snap)}\n`);
      }
    };
    const refresh = () => {
      probeApi(baseUrl)
        .then((fresh) => {
          if (isStaticPayload(fresh)) payload = fresh;
        })
        .catch(() => {});
    };
    const timer = setInterval(() => {
      tickCount += 1;
      draw();
      if (tickCount % 30 === 0) refresh();
    }, interval);
    const stop = () => {
      clearInterval(timer);
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      process.off('exit', restoreCursor);
      restoreCursor();
      resolve(0);
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    process.on('exit', restoreCursor);
    draw();
  });
}

async function komutIzleAkilli(baseUrl, opts) {
  let payload;
  try {
    payload = await probeApi(baseUrl);
  } catch (error) {
    if (error?.status) {
      console.error(red(`API hatası (HTTP ${error.status}): ${error.message}`));
    } else {
      printConnectionError(error, baseUrl);
    }
    return 1;
  }
  if (isStaticPayload(payload)) {
    return komutIzleStatik(baseUrl, opts, payload);
  }
  return komutIzle(baseUrl, opts);
}

async function komutSunucu(baseUrl, opts) {
  const { startServer, DEFAULT_PORT } = await import('./server.js');
  let port = Number.isFinite(opts.port) ? opts.port : undefined;
  if (port === undefined) {
    try {
      const parsed = new URL(baseUrl);
      if (parsed.port) port = Number(parsed.port);
    } catch {
      // yoksay
    }
  }
  const srv = await startServer({
    port: port ?? DEFAULT_PORT,
    host: opts.host || process.env.HOST || '127.0.0.1',
  });
  const shutdown = async () => {
    try {
      await srv.close();
    } finally {
      process.exit(0);
    }
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return null; // süreç sunucu kapanana kadar açık kalır
}

const STATE_COMMANDS = {
  durum: { view: 'full', render: (data, baseUrl) => renderDurum(data, baseUrl) },
  status: { view: 'full', render: (data, baseUrl) => renderDurum(data, baseUrl) },
  kronometre: { view: 'timer', render: (data) => renderKronometre(data) },
  timer: { view: 'timer', render: (data) => renderKronometre(data) },
  sayaclar: { view: 'counters', render: (data) => renderSayaclar(data) },
  counters: { view: 'counters', render: (data) => renderSayaclar(data) },
  kur: { view: 'rates', render: (data) => renderKur(data) },
  rates: { view: 'rates', render: (data) => renderKur(data) },
};

function viewOfState(snap, view) {
  if (view === 'full') return snap;
  const base = {
    api: snap.api,
    ...(snap.mode ? { mode: snap.mode } : {}),
    ...(snap.static ? { static: true } : {}),
    ...(snap.startedAt ? { startedAt: snap.startedAt } : {}),
  };
  if (view === 'timer') {
    return {
      ...base,
      running: snap.running,
      elapsedMs: snap.elapsedMs,
      elapsedSeconds: snap.elapsedSeconds,
      formatted: snap.formatted,
      serverTime: snap.serverTime,
    };
  }
  if (view === 'counters') {
    return {
      ...base,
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
  }
  if (view === 'rates') {
    return {
      ...base,
      rates: snap.rates,
      ratesSource: snap.ratesSource,
      ratesUpdatedAt: snap.ratesUpdatedAt,
      ...(snap.ratesError ? { ratesError: snap.ratesError } : {}),
      serverTime: snap.serverTime,
    };
  }
  return snap;
}

const POST_COMMANDS = {
  sifirla: { path: '/api/sifirla', render: (data, baseUrl) => `Sıfırlandı.\n${renderDurum(data, baseUrl)}` },
  reset: { path: '/api/sifirla', render: (data, baseUrl) => `Sıfırlandı.\n${renderDurum(data, baseUrl)}` },
  durdur: { path: '/api/durdur', render: (data, baseUrl) => `Duraklatıldı.\n${renderDurum(data, baseUrl)}` },
  pause: { path: '/api/durdur', render: (data, baseUrl) => `Duraklatıldı.\n${renderDurum(data, baseUrl)}` },
  baslat: { path: '/api/baslat', render: (data, baseUrl) => `Çalışıyor.\n${renderDurum(data, baseUrl)}` },
  start: { path: '/api/baslat', render: (data, baseUrl) => `Çalışıyor.\n${renderDurum(data, baseUrl)}` },
  yenile: { path: '/api/kur/yenile', render: (data) => `Kurlar yenilendi.\n${renderKur(data)}` },
  'kur-yenile': { path: '/api/kur/yenile', render: (data) => `Kurlar yenilendi.\n${renderKur(data)}` },
};

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(red(error.message));
    console.error(dim('Yardım için: node cli.js yardim'));
    return 1;
  }

  if (opts.help) {
    process.stdout.write(HELP);
    return 0;
  }

  const command = (opts._[0] || 'izle').toLowerCase();
  if (command === 'yardim' || command === 'help' || command === '--help') {
    process.stdout.write(HELP);
    return 0;
  }

  let baseUrl;
  try {
    const defaultApi = process.env.KRONOMETRE_API || `http://127.0.0.1:${process.env.PORT || 8787}`;
    baseUrl = normalizeBaseUrl(opts.api || defaultApi);
  } catch {
    console.error(red(`Geçersiz API adresi: ${opts.api || process.env.KRONOMETRE_API}`));
    return 1;
  }

  if (command === 'izle' || command === 'watch') {
    return komutIzleAkilli(baseUrl, opts);
  }

  if (command === 'sunucu' || command === 'server') {
    try {
      return await komutSunucu(baseUrl, opts);
    } catch (error) {
      console.error(red(`Sunucu başlatılamadı: ${error.message}`));
      return 1;
    }
  }

  try {
    if (command === 'json') {
      const snap = await fetchStateSnapshot(baseUrl);
      process.stdout.write(`${JSON.stringify(snap, null, 2)}\n`);
      return 0;
    }

    if (STATE_COMMANDS[command]) {
      const entry = STATE_COMMANDS[command];
      const snap = await fetchStateSnapshot(baseUrl);
      const data = viewOfState(snap, entry.view);
      if (opts.json) {
        process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
      } else {
        process.stdout.write(entry.render(data, baseUrl));
      }
      return 0;
    }

    if (command === 'api' || command === 'docs') {
      let info = null;
      let rawText = null;
      try {
        const result = await apiRequest(baseUrl, '/api');
        if (result.data) {
          info = result.data;
          rawText = result.text;
        }
      } catch (error) {
        if (!error?.status) throw error;
      }
      if (!info) {
        const result = await apiRequest(baseUrl, '/api/index.json');
        info = result.data;
        rawText = result.text;
      }
      if (!info) throw Object.assign(new Error('API dokümanı bulunamadı'), { status: 404 });
      if (opts.json) {
        process.stdout.write(rawText.endsWith('\n') ? rawText : `${rawText}\n`);
      } else {
        process.stdout.write(renderInfo(info));
      }
      return 0;
    }

    if (command === 'saglik' || command === 'health') {
      const { data, text } = await apiRequest(baseUrl, '/api/saglik');
      if (opts.json) {
        process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
      } else if (isStaticPayload(data)) {
        process.stdout.write(`${green('ok')} · ${data.api} v${data.version} · statik API (GitHub Pages)\n`);
      } else {
        process.stdout.write(`${green('ok')} · ${data.api} v${data.version} · çalışma süresi ${data.uptimeSeconds} sn\n`);
      }
      return 0;
    }

    if (POST_COMMANDS[command]) {
      const entry = POST_COMMANDS[command];
      let probe = null;
      try {
        probe = await probeApi(baseUrl);
      } catch (error) {
        if (!error?.status) throw error;
      }
      if (isStaticPayload(probe)) {
        console.error(yellow('Bu adres statik (GitHub Pages) API; salt okunurdur.'));
        console.error(dim('sifirla / durdur / baslat / yenile için dinamik sunucu gerekir: node server.js'));
        return 1;
      }
      const { data, text } = await apiRequest(baseUrl, entry.path, { method: 'POST' });
      if (opts.json) {
        process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);
      } else {
        process.stdout.write(entry.render(data, baseUrl));
      }
      return 0;
    }

    console.error(red(`Bilinmeyen komut: ${command}`));
    console.error(dim('Komut listesi için: node cli.js yardim'));
    return 1;
  } catch (error) {
    if (error?.status) {
      console.error(red(`API hatası (HTTP ${error.status}): ${error.message}`));
      return 1;
    }
    printConnectionError(error, baseUrl);
    return 1;
  }
}

main()
  .then((code) => {
    if (typeof code === 'number' && code !== 0) process.exitCode = code;
  })
  .catch((error) => {
    console.error(red(`Beklenmeyen hata: ${error?.stack || error}`));
    process.exitCode = 1;
  });
