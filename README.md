# Kronometre ve Sayaçlar + API

Bu depo, [mrcbrbn5361.github.io](https://mrcbrbn5361.github.io/) sitesinin kaynak kodunu (kronometre + TRY/USD/EUR/GBP sayaçları + toplam Türk Lirası tutarı) ve **doğrudan aynı adres altında çalışan API** sistemini içerir.

- **GitHub Pages'te (statik API):** `https://mrcbrbn5361.github.io/api/durum.json` gibi adresler doğrudan JSON döner. Sunucu kodu çalışmadığı için bu sürüm **salt okunurdur**; güncel kronometre/sayaç/toplam değerleri yanıttaki `startedAt`, `counterIntervalsMs` ve `rates` alanlarından **istemcide** hesaplanır (formül aşağıda). Site de aynı API'yi kullanarak bu değerleri gösterir.
- **Yerel / kendi sunucunuzda (dinamik API):** `node server.js` ile çalışan sürüm aynı uçların yanında `sifirla`, `durdur`, `baslat`, `kur/yenile` kontrollerini ve canlı `/api/akis` akışını da sunar.

## Hızlı başlangıç

### GitHub Pages'te API (kurulum gerekmez)

Depo push edildiğinde API doğrudan sitenin altında yayınlanır:

```bash
curl https://mrcbrbn5361.github.io/api/durum.json
curl https://mrcbrbn5361.github.io/api/kur.json
curl https://mrcbrbn5361.github.io/api/kronometre.json
```

Uzantısız yollar da çalışır: `https://mrcbrbn5361.github.io/api/durum`, `/api/kur`, `/api/sayaclar`, `/api/saglik`, `/api/index.json`. İnsan okunur doküman: <https://mrcbrbn5361.github.io/api/> (statik HTML sayfası).

Terminalden canlı izleme (değerler istemcide hesaplanır):

```powershell
node cli.js izle --api https://mrcbrbn5361.github.io
node cli.js durum --api https://mrcbrbn5361.github.io
python ornekler/python.py --izle   # KRONOMETRE_API=https://mrcbrbn5361.github.io
```

### Yerel dinamik API

Gereksinim: **Node.js 18+** (veya Bun). Kurulacak paket yoktur.

```powershell
cd D:\kronometre
node server.js
```

Sunucu açılınca:

- Site: <http://127.0.0.1:8787/>
- API kökü / doküman: <http://127.0.0.1:8787/api>
- Canlı akış: <http://127.0.0.1:8787/api/akis>

Başka port için: `$env:PORT=9000; node server.js` (PowerShell) veya `PORT=9000 node server.js`.

Kronometre ve sayaçlar sunucu başladığı anda otomatik çalışmaya başlar. Dinamik API durumu bellekte tutulur; sunucu yeniden başlatılırsa sıfırdan başlar.

## GitHub Pages'te API nasıl çalışır?

GitHub Pages yalnızca statik dosya sunar; `server.js`, `cli.js` gibi dosyalar repoda dursa da çalıştırılmaz. Bu yüzden API iki parçayla statik olarak yayınlanır:

1. **`api/` klasöründeki JSON dosyaları** (`durum.json`, `kronometre.json`, `sayaclar.json`, `kur.json`, `saglik.json`, `index.json` ve uzantısız kopyaları `durum`, `kronometre`, ...). GitHub Pages bunları doğrudan `https://mrcbrbn5361.github.io/api/...` altından sunar. `.nojekyll` dosyası Jekyll işlemesini kapatır.
2. **Zamanla değişen değerler:** Dosyalarda sabit bir anlık görüntü değil, hesaplama temeli bulunur:
   - `startedAt`: kronometrenin başlangıç zamanı (ISO 8601)
   - `counterIntervalsMs`: sayaç artış aralıkları — `TRY: 1000, USD: 2000, EUR: 3000, GBP: 4000`
   - `rates`: son güncellenen döviz kurları (`1 USD/EUR/GBP = kaç TRY`)

   Güncel değerler istemcide şu formülle hesaplanır:

   ```text
   elapsedMs     = Date.now() - Date.parse(startedAt)
   elapsedSeconds = floor(elapsedMs / 1000)
   formatted     = SS:DD:SS
   counters[k]   = floor(elapsedMs / counterIntervalsMs[k])
   totalTRY      = counters.TRY
                 + counters.USD * rates.USD
                 + counters.EUR * rates.EUR
                 + counters.GBP * rates.GBP
   ```

   `cli.js` ve `ornekler/` altındaki tüm örnekler bu hesaplamayı otomatik yapar; `mode: "static"` gördüklerinde değerleri kendileri hesaplar.

### Güncelleme ve sıfırlama

- `api/` dosyaları `.github/workflows/static-api.yml` ile **her push'ta** ve **her gün 04:23 UTC'de** otomatik yeniden üretilir; kurlar tazelenir, `startedAt` korunur (kronometre kaldığı yerden devam eder).
- Elle üretmek için: `node scripts/build-static-api.mjs` (veya `npm run static-api`).
- Kronometreyi sıfırlamak için GitHub'da **Actions → Statik API güncelle → Run workflow** açıp `reset` seçeneğini işaretleyin; ya da yerelde `node scripts/build-static-api.mjs --reset` çalıştırıp `api/` klasörünü commit/push edin.
- Statik API'de `POST` kontrolleri (`sifirla`, `durdur`, `baslat`, `kur/yenile`) ve `/api/akis` akışı **yoktur** (GitHub Pages sunucu tarafı kod çalıştıramaz). Bunlar için `node server.js` gerekir. `?format=text` dönüşümü de statik dosyalarda uygulanmaz; terminal çıktısı için `cli.js` veya `ornekler/` kullanın.

## Terminal istemcisi (`cli.js`)

```powershell
node cli.js                  # canlı terminal ekranı (varsayılan komut: izle)
node cli.js durum            # tek seferlik özet
node cli.js json             # hesaplanmış tam JSON
node cli.js kronometre       # sadece kronometre
node cli.js sayaclar         # sayaçlar ve toplam
node cli.js kur              # döviz kurları
node cli.js durdur           # duraklat (dinamik sunucu)
node cli.js baslat           # devam ettir (dinamik sunucu)
node cli.js sifirla          # sıfırla (dinamik sunucu)
node cli.js yenile           # kurları hemen yenile (dinamik sunucu)
node cli.js izle --aralik 500
node cli.js sunucu           # API + site sunucusunu CLI üzerinden başlat
node cli.js yardim
```

GitHub Pages statik API'siyle:

```powershell
node cli.js durum --api https://mrcbrbn5361.github.io
node cli.js izle --api https://mrcbrbn5361.github.io
```

`izle` komutu dinamik API'de `/api/akis` akışına bağlanır; statik API'de ise `/api/durum` yükünü alıp değerleri her saniye kendisi hesaplar (30 saniyede bir kurları tazeler). Terminalde canlı bir gösterge paneli çizer (kronometre, sayaçlar, kurlar, toplam). Çıkmak için `Ctrl+C`. Çıktı bir boruya yönlendirilmişse (TTY değilse) her satır tek satırlık özet olarak yazılır:

```text
00:00:12 | TRY=12 USD=6 EUR=4 GBP=3 | Toplam=512.34 TRY | çalışıyor
```

Statik API'de `sifirla`, `durdur`, `baslat`, `yenile` komutları "statik API salt okunurdur" uyarısıyla çıkar.

## curl ile kullanım

Windows PowerShell'de `curl` bir takma ad olabilir; gerçek curl için `curl.exe` kullanın. Linux/macOS'ta `curl` yeterlidir.

### GitHub Pages (statik API — her yerden çalışır)

```bash
# Tam durum (JSON)
curl https://mrcbrbn5361.github.io/api/durum.json

# Sadece kurlar
curl https://mrcbrbn5361.github.io/api/kur.json

# Sadece kronometre alanları (startedAt + anlık görüntü)
curl https://mrcbrbn5361.github.io/api/kronometre.json

# Uzantısız yollar da aynı dosyayı döner
curl https://mrcbrbn5361.github.io/api/durum

# İnsan okunur API dokümanı
curl https://mrcbrbn5361.github.io/api/index.json
```

Statik JSON'da `formatted`, `counters`, `totalTRY` alanları dosyanın üretildiği andaki anlık görüntüdür; **güncel** değerler için `startedAt`, `counterIntervalsMs` ve `rates` alanlarını yukarıdaki formülle hesaplayın (hazır istemciler bunu zaten yapar).

### Yerel dinamik API (`node server.js`)

```bash
# Tam durum (JSON)
curl http://127.0.0.1:8787/api/durum

# Düz metin (terminalde okunaklı)
curl "http://127.0.0.1:8787/api/durum?format=text"

# Sadece kronometre (sadece "00:00:12" döner)
curl "http://127.0.0.1:8787/api/kronometre?format=text"

# Canlı akış — her saniye bir satır (Ctrl+C ile çık)
curl -N "http://127.0.0.1:8787/api/akis?format=text&interval=1000"

# Canlı akış — NDJSON (varsayılan, her satır bir JSON)
curl -N "http://127.0.0.1:8787/api/akis"

# Canlı akış — Server-Sent Events (SSE)
curl -N -H "Accept: text/event-stream" http://127.0.0.1:8787/api/akis

# Kontroller
curl -X POST http://127.0.0.1:8787/api/sifirla
curl -X POST http://127.0.0.1:8787/api/durdur
curl -X POST http://127.0.0.1:8787/api/baslat
curl -X POST http://127.0.0.1:8787/api/kur/yenile
```

Düz metin çıktısı `?format=text` (veya `Accept: text/plain`) ile istenir; varsayılan JSON'dur. `/api/durum?format=text` örneği:

```text
Kronometre : 00:00:12 (12 saniye) - çalışıyor
Sayaçlar   : TRY=12  USD=6  EUR=4  GBP=3
Kurlar     : 1 USD = 51.6130 TRY  |  1 EUR = 55.3805 TRY  |  1 GBP = 66.0621 TRY
Kur kaynağı: freecurrencyapi (2026-12-26T08:57:32.725Z)
Toplam     : 512.34 TRY
```

Akıştaki düz metin satırı:

```text
00:00:12 | TRY=12 USD=6 EUR=4 GBP=3 | Toplam=512.34 TRY
```

## API uçları

| Metot | Yol | Statik (GitHub Pages) | Dinamik (`node server.js`) |
| --- | --- | --- | --- |
| GET | `/api` | `api/index.html` dokümanı (uzantısız `/api/durum` gibi yollar da çalışır) | API dokümanı ve uç listesi |
| GET | `/api/saglik` | Servis durumu | Servis durumu |
| GET | `/api/durum` | Tam durum + hesaplama alanları | Tam durum: kronometre, sayaçlar, kurlar, toplam |
| GET | `/api/kronometre` | Kronometre + `startedAt` | Sadece kronometre |
| GET | `/api/sayaclar` | Sayaçlar, kurlar, toplam | Sayaçlar, kurlar ve toplam |
| GET | `/api/kur` | Kurlar (son üretimdeki) | Güncel döviz kurları |
| GET | `/api/akis` | — | Canlı akış (NDJSON / SSE / düz metin) |
| POST | `/api/sifirla` | — | Kronometre ve sayaçları sıfırla (çalışır duruma döner) |
| POST | `/api/durdur` | — | Duraklat |
| POST | `/api/baslat` | — | Duraklatılmışsa devam ettir |
| POST | `/api/kur/yenile` | — | Kurları hemen yenile |

Statik API'de `.json` uzantılı yollar kanoniktir; uzantısız kopyalar (`/api/durum`) da aynı içeriği döner. Dinamik API'de takma adlar da çalışır: `/api/state`, `/api/stopwatch`, `/api/timer`, `/api/counters`, `/api/rates`, `/api/stream`, `/api/health`, `/api/reset`, `/api/pause`, `/api/stop`, `/api/start`, `/api/resume`, `/api/rates/refresh`, `/api/yenile`.

`/api/akis` sorgu parametreleri: `interval` (veya `aralik`), 100–60000 ms arası, varsayılan 1000. Biçim: `?format=text`, `Accept: text/event-stream` (SSE) veya varsayılan NDJSON.

### Örnek JSON yanıtı (`GET /api/durum`)

Statik API (`https://mrcbrbn5361.github.io/api/durum.json`) yanıtı şu yapıdadır:

```json
{
  "api": "kronometre-api",
  "mode": "static",
  "static": true,
  "version": "1.0.0",
  "running": true,
  "startedAt": "2026-12-26T09:08:20.814Z",
  "counterIntervalsMs": {
    "TRY": 1000,
    "USD": 2000,
    "EUR": 3000,
    "GBP": 4000
  },
  "rates": {
    "USD": 51.6130087181,
    "EUR": 55.3804802007,
    "GBP": 66.062103314
  },
  "ratesSource": "freecurrencyapi",
  "ratesUpdatedAt": "2026-12-26T09:08:20.814Z",
  "generatedAt": "2026-12-26T09:08:20.814Z",
  "elapsedMs": 0,
  "elapsedSeconds": 0,
  "formatted": "00:00:00",
  "counters": { "TRY": 0, "USD": 0, "EUR": 0, "GBP": 0 },
  "totalTRY": 0,
  "totalTRYText": "0.00",
  "formul": "..."
}
```

`formatted`, `counters`, `totalTRY`, `totalTRYText` alanları `generatedAt` anındaki anlık görüntüdür; güncel değerler `startedAt` ve `counterIntervalsMs` ile istemcide hesaplanır.

Dinamik API (`node server.js`) yanıtında `mode: "static"` olmaz; `formatted`, `counters`, `totalTRY`, `totalTRYText` doğrudan istek anındaki güncel değerlerdir ve `serverTime` alanı bulunur. Alanlar:

- `formatted`: `SS:DD:SS` biçiminde geçen süre; `elapsedMs` / `elapsedSeconds` ham süre.
- `counters`: sıfırlamadan bu yana aktif süreye göre biriken sayaçlar — TRY her 1 sn, USD her 2 sn, EUR her 3 sn, GBP her 4 sn artar (sitedeki kuralların aynısı).
- `rates.USD` / `rates.EUR` / `rates.GBP`: 1 birim yabancı paranın TRY karşılığı.
- `totalTRY` (sayı) / `totalTRYText` (2 haneli metin): `TRY + USD*rates.USD + EUR*rates.EUR + GBP*rates.GBP`.
- `ratesSource`, `ratesUpdatedAt`, (varsa) `ratesError`: kur bilgisinin durumu. Dinamik sunucuda kurlar 5 dakikada bir freecurrencyapi'den yenilenir; hata olursa son başarılı kurlar korunur. Statik API'de kurlar GitHub Actions ile günde bir (ve her push'ta) tazelenir.
- Dinamik API yanıtlarında `Access-Control-Allow-Origin: *` vardır; tarayıcıdan ve her dilden çağrılabilir. GitHub Pages de statik dosyaları CORS'a açık şekilde sunar.

## Herhangi bir programlama dilinde kullanım

API düz HTTP + JSON olduğu için herhangi bir dilin standart HTTP istemcisiyle çağrılabilir. `ornekler/` klasöründe hazır, bağımlılıksız örnekler var; hepsi `KRONOMETRE_API` ortam değişkenini destekler, hem dinamik hem statik API'de çalışır ve `--izle` / `-Izle` ile her saniye terminale yazdırır:

| Dil | Dosya | Çalıştırma |
| --- | --- | --- |
| Python | `ornekler/python.py` | `python ornekler/python.py` (`--izle`) |
| Node.js | `ornekler/node.mjs` | `node ornekler/node.mjs` (`--izle`) |
| PowerShell | `ornekler/powershell.ps1` | `powershell -File ornekler\powershell.ps1` (`-Izle`) |
| PHP | `ornekler/php.php` | `php ornekler/php.php` (`--izle`) |
| Go | `ornekler/go.go` | `go run ornekler/go.go` (`--izle`) |
| Bash + curl | `ornekler/curl-ornekleri.sh` | `bash ornekler/curl-ornekleri.sh` |

GitHub Pages API'siyle çalıştırma örnekleri:

```powershell
$env:KRONOMETRE_API = 'https://mrcbrbn5361.github.io'
python ornekler/python.py --izle
node ornekler/node.mjs --izle
powershell -File ornekler\powershell.ps1 -Izle
php ornekler/php.php --izle
go run ornekler/go.go --izle
```

Örnek çıktı:

```text
00:00:12 | TRY=12 USD=6 EUR=4 GBP=3 | Toplam=512.34 TRY | çalışıyor
```

Herhangi bir dilde yapılacak tek şey `GET <API>/api/durum` (gerekirse `/api/durum.json`) isteyip JSON'daki `formatted`, `counters`, `totalTRYText` alanlarını yazdırmaktır. Dinamik API'de canlı izlemek için `/api/akis` akışı okunabilir ya da saniyede bir `/api/durum` çağrılabilir. Statik API'de yanıt bir kez alınır, `mode: "static"` ise değerler `startedAt` ve `counterIntervalsMs` ile her saniye yeniden hesaplanır (kurları tazelemek için yanıt birkaç dakikada bir yeniden alınabilir).

## Site ile API birlikte çalışma

`index.html` sayfa yüklenirken API'yi kontrol eder (`API_BASE` boşsa aynı kökteki `/api/durum`, 404 olursa `/api/durum.json`; doluysa `API_BASE + ...`):

- **Statik API (GitHub Pages):** Sayfa `mode: "static"` yanıtını görür ve `data-kronometre-api="statik"` işaretini koyar. Kronometre ve sayaçlar `startedAt` + `counterIntervalsMs` ile tarayıcıda her saniye güncellenir; sayfa yenilense bile aynı başlangıç noktasından devam eder. Kurlar API yükünden gelir, 5 dakikada bir yük yeniden okunur.
- **Dinamik API (`node server.js`):** Sayfa `data-kronometre-api="bagli"` işaretini koyar ve her saniye sunucu durumuyla senkronlanır; `curl -X POST .../api/sifirla`, `/api/durdur`, `/api/baslat` gibi çağrılar açık sayfaya da yansır.
- **API yoksa:** Orijinal davranış aynen sürer: sayaçlar tarayıcıda ilerler, kurlar doğrudan freecurrencyapi'den 5 dakikada bir çekilir.

## Ortam değişkenleri

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `PORT` | `8787` | Sunucu portu |
| `HOST` | `127.0.0.1` | Dinlenecek adres; yerel ağa açmak için `0.0.0.0` |
| `FREECURRENCYAPI_KEY` | Sitedeki mevcut anahtar | Kur servisi API anahtarı |
| `KRONOMETRE_API` | `http://127.0.0.1:8787` | CLI ve örneklerin bağlanacağı adres (`https://mrcbrbn5361.github.io` olabilir) |
| `KRONOMETRE_KUR_KAPALI` | - | `1` ise kur servisine istek atılmaz (çevrimdışı/test) |
| `STATIC_API_BASE_URL` | `https://mrcbrbn5361.github.io` | Statik API dosyalarındaki örnek/doküman adresleri |

## Testler

```powershell
npm test
```

`node --test` ile çalışan testler durum hesaplarını, sıfırla/duraklat/baslat akışını, JSON/metin yanıtlarını, takma adları, canlı akış biçimlerini (NDJSON/SSE/metin), CORS/404/405 davranışını, statik siteyi, kur yenileme başarı/hatasını ve statik API üretimini doğrular.

## Dosya yapısı

```text
index.html                 Site (statik veya dinamik API varsa otomatik bağlanır, yoksa bağımsız çalışır)
server.js                  Dinamik HTTP API + statik site sunucusu (sıfır bağımlılık)
cli.js                     Terminal istemcisi (statik + dinamik API, canlı izleme, kontroller)
api/                       GitHub Pages'te yayınlanan statik API dosyaları (JSON + uzantısız kopyalar + index.html)
scripts/build-static-api.mjs  Statik API dosyalarını üretir/yeniler
.github/workflows/static-api.yml  Push + günlük zamanlanmış statik API güncelleme
.nojekyll                  GitHub Pages'te Jekyll işlemesini kapatır
package.json               npm start / static-api / test betikleri
render.yaml                (İsteğe bağlı) Render.com ücretsiz dinamik API deploy tanımı
Dockerfile                 (İsteğe bağlı) VPS / Fly.io / Koyeb için dinamik API konteyneri
test/api.test.js           Dinamik API testleri
test/static-api.test.js    Statik API testleri
ornekler/                  Python, Node.js, PowerShell, PHP, Go, curl örnekleri
```

## İsteğe bağlı: dinamik API'yi ayrı bir sunucuya deploy etme

Statik API salt okunurdur. `sifirla`, `durdur`, `baslat`, `kur/yenile` kontrollerini ve `/api/akis` canlı akışını uzaktan da kullanmak isterseniz bu depoyu Node.js çalıştırabilen bir yere (Render, Railway, Fly.io, Koyeb, VPS) koyabilirsiniz. Başlatma komutu `node server.js`; platformun verdiği `PORT` kullanılır. Render, Railway, Fly, Heroku ve Koyeb ortamlarında `HOST` verilmemişse sunucu otomatik olarak `0.0.0.0`'a bağlanır; diğer ortamlarda `HOST=0.0.0.0` verin. Docker ile: `docker build -t kronometre-api . && docker run -p 8787:8787 kronometre-api`. Siteyi bu dinamik API'ye bağlamak için `index.html` içindeki `API_BASE` değerine adresi yazın; boş bırakırsanız site GitHub Pages'teki statik API'yi kullanır.
