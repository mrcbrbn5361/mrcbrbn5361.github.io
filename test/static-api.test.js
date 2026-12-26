import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildStaticPayloads, generateStaticApi } from '../scripts/build-static-api.mjs';

const BASE = 'https://mrcbrbn5361.github.io';
const RATES = { USD: 10, EUR: 20, GBP: 30 };
const STARTED = '2026-12-26T09:00:00.000Z';

test('statik API yükleri startedAt, aralıklar ve anlık görüntüyü içerir', () => {
  const now = Date.parse(STARTED) + 12_345;
  const files = buildStaticPayloads({
    startedAt: STARTED,
    rates: RATES,
    ratesSource: 'test',
    ratesUpdatedAt: STARTED,
    now,
    baseUrl: BASE,
  });

  const durum = JSON.parse(files['durum.json']);
  assert.equal(durum.api, 'kronometre-api');
  assert.equal(durum.mode, 'static');
  assert.equal(durum.static, true);
  assert.equal(durum.startedAt, STARTED);
  assert.deepEqual(durum.counterIntervalsMs, { TRY: 1000, USD: 2000, EUR: 3000, GBP: 4000 });
  assert.equal(durum.elapsedMs, 12_345);
  assert.equal(durum.elapsedSeconds, 12);
  assert.equal(durum.formatted, '00:00:12');
  assert.deepEqual(durum.counters, { TRY: 12, USD: 6, EUR: 4, GBP: 3 });
  assert.equal(durum.totalTRY, 242);
  assert.equal(durum.totalTRYText, '242.00');
  assert.deepEqual(durum.rates, RATES);
  assert.equal(durum.generatedAt, new Date(now).toISOString());

  // Uzantısız kopyalar .json içerikleriyle aynıdır
  for (const name of ['durum', 'kronometre', 'sayaclar', 'kur', 'saglik']) {
    assert.equal(files[name], files[`${name}.json`]);
  }

  const kur = JSON.parse(files['kur.json']);
  assert.deepEqual(kur.rates, RATES);
  assert.equal(kur.mode, 'static');

  const info = JSON.parse(files['index.json']);
  assert.equal(info.saltOkunur, true);
  assert.ok(info.uclar.some((u) => u.yol === '/api/durum.json'));
  assert.ok(info.ornekler.some((o) => o.includes(`${BASE}/api/durum.json`)));

  assert.match(files['index.html'], /Kronometre API/);
  assert.match(files['index.html'], /00:00:12/);
});

test('generateStaticApi mevcut startedAt değerini korur, reset sıfırlar', async (t) => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kronometre-static-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const first = await generateStaticApi({
    reset: true,
    now: Date.parse(STARTED),
    fetchRates: false,
    baseUrl: BASE,
    apiDir: dir,
  });
  assert.equal(first.startedAt, STARTED);
  assert.ok(first.files.includes('durum.json'));
  assert.ok(first.files.includes('durum'));
  assert.ok(first.files.includes('index.html'));

  const second = await generateStaticApi({
    reset: false,
    now: Date.parse(STARTED) + 10_000,
    fetchRates: false,
    baseUrl: BASE,
    apiDir: dir,
  });
  assert.equal(second.startedAt, STARTED);
  const durum = JSON.parse(await readFile(path.join(dir, 'durum.json'), 'utf8'));
  assert.equal(durum.startedAt, STARTED);
  assert.equal(durum.formatted, '00:00:10');
  assert.equal(durum.counters.TRY, 10);
  assert.equal(durum.counters.USD, 5);

  const third = await generateStaticApi({
    reset: true,
    now: Date.parse(STARTED) + 20_000,
    fetchRates: false,
    baseUrl: BASE,
    apiDir: dir,
  });
  assert.equal(third.startedAt, new Date(Date.parse(STARTED) + 20_000).toISOString());
});
