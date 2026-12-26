<?php
// Kronometre API örneği — PHP (yerleşik file_get_contents, ek kütüphane gerekmez)
// Hem yerel dinamik API hem de GitHub Pages statik API'siyle çalışır.
// Kullanım: php ornekler/php.php [--izle]
$api = rtrim(getenv('KRONOMETRE_API') ?: 'http://127.0.0.1:8787', '/');
$izle = in_array('--izle', $argv ?? [], true);

function iso_to_ms(string $iso): float
{
    $dt = new DateTimeImmutable($iso);
    return ((float) $dt->format('U')) * 1000 + (int) $dt->format('v');
}

function durum_al(string $api): array
{
    $ctx = stream_context_create(['http' => ['timeout' => 5, 'ignore_errors' => true]]);
    $veri = json_decode((string) @file_get_contents("$api/api/durum", false, $ctx), true);
    if (!is_array($veri)) {
        $veri = json_decode((string) @file_get_contents("$api/api/durum.json", false, $ctx), true);
    }
    if (!is_array($veri)) {
        fwrite(STDERR, "API'ye ulaşılamadı: $api\n");
        exit(1);
    }
    if (($veri['mode'] ?? '') !== 'static') {
        return $veri;
    }

    $ms = max(0, (int) floor(microtime(true) * 1000 - iso_to_ms($veri['startedAt'])));
    $araliklar = $veri['counterIntervalsMs'] ?? ['TRY' => 1000, 'USD' => 2000, 'EUR' => 3000, 'GBP' => 4000];
    $sayaclar = [];
    foreach ($araliklar as $kod => $aralik) {
        $sayaclar[$kod] = intdiv($ms, max(1, (int) $aralik));
    }
    $kurlar = $veri['rates'] ?? [];
    $toplam =
        ($sayaclar['TRY'] ?? 0) +
        ($sayaclar['USD'] ?? 0) * ($kurlar['USD'] ?? 0) +
        ($sayaclar['EUR'] ?? 0) * ($kurlar['EUR'] ?? 0) +
        ($sayaclar['GBP'] ?? 0) * ($kurlar['GBP'] ?? 0);
    $saniye = intdiv($ms, 1000);
    $veri['running'] = true;
    $veri['formatted'] = sprintf('%02d:%02d:%02d', intdiv($saniye, 3600), intdiv($saniye % 3600, 60), $saniye % 60);
    $veri['counters'] = $sayaclar;
    $veri['totalTRYText'] = number_format($toplam, 2, '.', '');
    return $veri;
}

function yaz(array $veri): void
{
    $c = $veri['counters'];
    printf(
        "%s | TRY=%d USD=%d EUR=%d GBP=%d | Toplam=%s TRY | %s\n",
        $veri['formatted'],
        $c['TRY'] ?? 0,
        $c['USD'] ?? 0,
        $c['EUR'] ?? 0,
        $c['GBP'] ?? 0,
        $veri['totalTRYText'],
        $veri['running'] ? 'çalışıyor' : 'duraklatıldı'
    );
}

do {
    yaz(durum_al($api));
    if ($izle) {
        sleep(1);
    }
} while ($izle);
