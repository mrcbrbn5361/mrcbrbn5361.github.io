import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createKronometreState,
  startServer,
  fetchRatesFromFreecurrencyapi,
  formatDuration,
} from '../server.js';

async function readFirstChunk(response, { cancel = true } = {}) {
  const reader = response.body.getReader();
  const { value } = await reader.read();
  const text = new TextDecoder().decode(value);
  if (cancel) await reader.cancel().catch(() => {});
  return text;
}

test('formatDuration saat/dakika/saniye biçimlendirir', () => {
  assert.equal(formatDuration(0), '00:00:00');
  assert.equal(formatDuration(65), '00:01:05');
  assert.equal(formatDuration(3661), '01:01:01');
  assert.equal(formatDuration(360000), '100:00:00');
});

test('durum, sayaçlar, toplam, duraklat/baslat/sifirla çalışır', async (t) => {
  let current = 1_700_000_000_000;
  const now = () => current;
  const state = createKronometreState({ now });
  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    state,
    now,
    enableRates: false,
    silent: true,
  });
  t.after(() => srv.close());

  state.setRates({ USD: 10, EUR: 20, GBP: 30 }, { source: 'test' });
  current += 12345;

  const res = await fetch(`${srv.url}/api/durum`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('x-kronometre-api'), '1');
  const data = await res.json();

  assert.equal(data.api, 'kronometre-api');
  assert.equal(data.running, true);
  assert.equal(data.elapsedMs, 12345);
  assert.equal(data.elapsedSeconds, 12);
  assert.equal(data.formatted, '00:00:12');
  assert.deepEqual(data.counters, { TRY: 12, USD: 6, EUR: 4, GBP: 3 });
  assert.deepEqual(data.rates, { USD: 10, EUR: 20, GBP: 30 });
  assert.equal(data.totalTRY, 242);
  assert.equal(data.totalTRYText, '242.00');
  assert.equal(data.serverTime, new Date(current).toISOString());

  // Durdur: süre ilerlememeli
  current += 1000;
  let r = await fetch(`${srv.url}/api/durdur`, { method: 'POST' });
  assert.equal(r.status, 200);
  let snap = await r.json();
  assert.equal(snap.running, false);
  assert.equal(snap.elapsedMs, 13345);

  current += 5000;
  snap = await (await fetch(`${srv.url}/api/durum`)).json();
  assert.equal(snap.running, false);
  assert.equal(snap.elapsedMs, 13345);
  assert.equal(snap.elapsedSeconds, 13);

  // Baslat: kaldığı yerden devam etmeli
  r = await fetch(`${srv.url}/api/baslat`, { method: 'POST' });
  snap = await r.json();
  assert.equal(snap.running, true);
  current += 655; // toplam 14000 ms
  snap = await (await fetch(`${srv.url}/api/durum`)).json();
  assert.equal(snap.elapsedMs, 14000);
  assert.equal(snap.elapsedSeconds, 14);
  assert.deepEqual(snap.counters, { TRY: 14, USD: 7, EUR: 4, GBP: 3 });
  assert.equal(snap.totalTRY, 14 + 7 * 10 + 4 * 20 + 3 * 30);

  // Sifirla: sıfırdan başlamalı ve çalışır olmalı
  r = await fetch(`${srv.url}/api/sifirla`, { method: 'POST' });
  snap = await r.json();
  assert.equal(snap.running, true);
  assert.equal(snap.elapsedMs, 0);
  current += 2500;
  snap = await (await fetch(`${srv.url}/api/durum`)).json();
  assert.equal(snap.elapsedSeconds, 2);
  assert.deepEqual(snap.counters, { TRY: 2, USD: 1, EUR: 0, GBP: 0 });
  assert.equal(snap.totalTRY, 12);
});

test('uçlar JSON, text/plain ve takma adlarla doğru yanıt verir', async (t) => {
  let current = 1_000_000;
  const state = createKronometreState({ now: () => current });
  state.setRates({ USD: 51.6130087181, EUR: 60.25, GBP: 69.5 }, { source: 'test', updatedAt: new Date(current).toISOString() });
  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    state,
    enableRates: false,
    silent: true,
  });
  t.after(() => srv.close());
  current += 65_000;

  const timerJson = await (await fetch(`${srv.url}/api/kronometre`)).json();
  assert.equal(timerJson.formatted, '00:01:05');
  assert.equal(timerJson.elapsedSeconds, 65);
  assert.equal(timerJson.running, true);

  const timerTextRes = await fetch(`${srv.url}/api/kronometre?format=text`);
  assert.match(timerTextRes.headers.get('content-type'), /text\/plain/);
  assert.equal(await timerTextRes.text(), '00:01:05\n');

  const stateTextRes = await fetch(`${srv.url}/api/durum`, { headers: { accept: 'text/plain' } });
  assert.match(stateTextRes.headers.get('content-type'), /text\/plain/);
  const stateText = await stateTextRes.text();
  assert.match(stateText, /Kronometre : 00:01:05 \(65 saniye\) - çalışıyor/);
  assert.match(stateText, /Sayaçlar\s+: TRY=65\s+USD=32\s+EUR=21\s+GBP=16/);
  assert.match(stateText, /Toplam\s+: .* TRY/);

  const counters = await (await fetch(`${srv.url}/api/sayaclar`)).json();
  assert.deepEqual(counters.counters, { TRY: 65, USD: 32, EUR: 21, GBP: 16 });
  assert.equal(counters.totalTRYText, (65 + 32 * 51.6130087181 + 21 * 60.25 + 16 * 69.5).toFixed(2));

  const ratesText = await (await fetch(`${srv.url}/api/kur?format=text`)).text();
  assert.match(ratesText, /1 USD = 51\.6130 TRY/);
  assert.match(ratesText, /1 EUR = 60\.2500 TRY/);
  assert.match(ratesText, /1 GBP = 69\.5000 TRY/);

  // Takma adlar
  const aliasState = await (await fetch(`${srv.url}/api/state`)).json();
  assert.equal(aliasState.formatted, '00:01:05');
  const aliasCounters = await (await fetch(`${srv.url}/api/counters`)).json();
  assert.deepEqual(aliasCounters.counters, counters.counters);
  const aliasRates = await (await fetch(`${srv.url}/api/rates`)).json();
  assert.equal(aliasRates.rates.USD, 51.6130087181);

  const info = await (await fetch(`${srv.url}/api`)).json();
  assert.equal(info.api, 'kronometre-api');
  assert.ok(Array.isArray(info.uclar));
  assert.ok(info.uclar.length >= 8);
  const infoText = await (await fetch(`${srv.url}/api?format=text`)).text();
  assert.match(infoText, /GET\s+\/api\/durum/);

  const health = await (await fetch(`${srv.url}/api/saglik`)).json();
  assert.equal(health.ok, true);
  assert.equal(await (await fetch(`${srv.url}/api/health?format=text`)).text(), 'ok\n');
});

test('canlı akış: NDJSON, düz metin ve SSE', async (t) => {
  let current = 5_000_000;
  const state = createKronometreState({ now: () => current });
  state.setRates({ USD: 10, EUR: 20, GBP: 30 }, { source: 'test' });
  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    state,
    enableRates: false,
    silent: true,
  });
  t.after(() => srv.close());
  current += 65_000;

  const ndjsonRes = await fetch(`${srv.url}/api/akis?interval=200`);
  assert.match(ndjsonRes.headers.get('content-type'), /application\/x-ndjson/);
  const firstLine = await readFirstChunk(ndjsonRes);
  const firstSnap = JSON.parse(firstLine.trim().split('\n')[0]);
  assert.equal(firstSnap.formatted, '00:01:05');
  assert.deepEqual(firstSnap.counters, { TRY: 65, USD: 32, EUR: 21, GBP: 16 });

  const textRes = await fetch(`${srv.url}/api/akis?format=text&interval=200`);
  assert.match(textRes.headers.get('content-type'), /text\/plain/);
  const textLine = await readFirstChunk(textRes);
  assert.match(textLine, /^00:01:05 \| TRY=65 USD=32 EUR=21 GBP=16 \| Toplam=.* TRY/);

  const sseRes = await fetch(`${srv.url}/api/akis`, { headers: { accept: 'text/event-stream' } });
  assert.match(sseRes.headers.get('content-type'), /text\/event-stream/);
  const sseChunk = await readFirstChunk(sseRes);
  assert.match(sseChunk, /^event: durum\ndata: \{.*\}\n\n/);
});

test('CORS, 404, 405 ve statik site', async (t) => {
  const state = createKronometreState({ now: () => 1_000_000 });
  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    state,
    enableRates: false,
    silent: true,
  });
  t.after(() => srv.close());

  const options = await fetch(`${srv.url}/api/durum`, { method: 'OPTIONS' });
  assert.equal(options.status, 204);
  assert.equal(options.headers.get('access-control-allow-origin'), '*');
  assert.match(options.headers.get('access-control-allow-methods'), /POST/);

  const notFound = await fetch(`${srv.url}/api/olmayan`);
  assert.equal(notFound.status, 404);
  const notFoundBody = await notFound.json();
  assert.equal(notFoundBody.error, 'bulunamadi');

  const wrongMethod = await fetch(`${srv.url}/api/durum`, { method: 'POST' });
  assert.equal(wrongMethod.status, 405);
  assert.equal(wrongMethod.headers.get('allow'), 'GET, HEAD');
  assert.equal((await wrongMethod.json()).error, 'metot_desteklenmiyor');

  const wrongMethod2 = await fetch(`${srv.url}/api/sifirla`);
  assert.equal(wrongMethod2.status, 405);
  assert.equal(wrongMethod2.headers.get('allow'), 'POST');

  const index = await fetch(`${srv.url}/`);
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type'), /text\/html/);
  const html = await index.text();
  assert.match(html, /<title>Kronometre ve Sayaçlar<\/title>/);
  assert.match(html, /syncWithApi/);

  const miss = await fetch(`${srv.url}/bilinmeyen`);
  assert.equal(miss.status, 404);
});

test('fetchRatesFromFreecurrencyapi üç çağrıyı doğru birleştirir', async () => {
  const calls = [];
  const fakeFetch = async (url) => {
    const parsed = new URL(String(url));
    const base = parsed.searchParams.get('base_currency') || 'USD';
    calls.push({ base, key: parsed.searchParams.get('apikey'), currencies: parsed.searchParams.get('currencies') });
    const map = { USD: 51.6, EUR: 60.2, GBP: 69.4 };
    return {
      ok: true,
      status: 200,
      async json() {
        return { data: { TRY: map[base] } };
      },
    };
  };
  const rates = await fetchRatesFromFreecurrencyapi({ apiKey: 'test-key', fetchImpl: fakeFetch });
  assert.deepEqual(rates, { USD: 51.6, EUR: 60.2, GBP: 69.4 });
  assert.deepEqual(calls.map((c) => c.base).sort(), ['EUR', 'GBP', 'USD']);
  for (const call of calls) {
    assert.equal(call.key, 'test-key');
    assert.equal(call.currencies, 'TRY');
  }
});

test('POST /api/kur/yenile başarı ve hatayı doğru raporlar', async (t) => {
  let mode = 'ok';
  const fakeFetch = async (url) => {
    if (mode === 'fail') throw new Error('ağ yok');
    const parsed = new URL(String(url));
    const base = parsed.searchParams.get('base_currency') || 'USD';
    const map = { USD: 40, EUR: 45, GBP: 50 };
    return { ok: true, status: 200, async json() { return { data: { TRY: map[base] } }; } };
  };
  const state = createKronometreState({ now: () => 1_000_000 });
  const srv = await startServer({
    port: 0,
    host: '127.0.0.1',
    state,
    enableRates: true,
    initialRates: false,
    fetchImpl: fakeFetch,
    silent: true,
  });
  t.after(() => srv.close());

  let res = await fetch(`${srv.url}/api/kur/yenile`, { method: 'POST' });
  assert.equal(res.status, 200);
  let data = await res.json();
  assert.deepEqual(data.rates, { USD: 40, EUR: 45, GBP: 50 });
  assert.equal(data.ratesSource, 'freecurrencyapi');

  mode = 'fail';
  res = await fetch(`${srv.url}/api/kur/yenile`, { method: 'POST' });
  assert.equal(res.status, 502);
  data = await res.json();
  assert.equal(data.error, 'kur_guncellenemedi');
  assert.match(data.message, /ağ yok/);
  // Önceki kurlar korunur
  assert.deepEqual(data.rates, { USD: 40, EUR: 45, GBP: 50 });

  const textRes = await fetch(`${srv.url}/api/kur/yenile?format=text`, { method: 'POST' });
  assert.equal(textRes.status, 502);
  assert.match(await textRes.text(), /Kur güncellenemedi: ağ yok/);
});
