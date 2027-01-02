<?php
/**
 * Cases of the form handler's rate counter that need two requests at the same moment,
 * replayed one step at a time, and one run of many requests truly at once.
 * Run by tests/unit/hostinger-php.test.ts:  php rate-counter-cases.php <api folder> <empty data folder> <case> [rounds]
 * Prints one line of JSON.
 */
declare(strict_types=1);
[, $api, $data, $case] = $argv;
define('WV_API', true);
define('WV_API_DIR', $api);
require $api . '/src/http.php';
require $api . '/src/store.php';
// As index.php does: a PHP warning is a fault, not something to carry on from.
set_error_handler(static function (int $severity, string $message, string $file = '', int $line = 0): bool {
    if (!(error_reporting() & $severity)) return false;
    throw new ErrorException($message, 0, $severity, $file, $line);
});

$now = time();
$folder = $data . '/ratelimit';
mkdir($folder, 0700, true);
$name = static fn (string $letter): string => $folder . '/' . str_repeat($letter, 32) . '.json';
$spent = static fn (string $f) => file_put_contents($f, json_encode(['count' => 5, 'resetAt' => $now - 1]));
$out = static function (array $result): void { echo json_encode($result), "\n"; };

if ($case === 'newer-file') {
    $f = $name('a');
    $spent($f);
    $opened = fopen($f, 'r');                       // a sweep has opened the spent file,
    unlink($f);                                     // another request's sweep deletes it,
    file_put_contents($f, json_encode(['count' => 2, 'resetAt' => $now + 600])); // and the sender's next enquiry starts a new count
    wv_rate_sweep_file($f, $opened, $now);          // before the first sweep locks and reads what it opened.
    fclose($opened);
    $out(['kept' => is_file($f), 'count' => is_file($f) ? json_decode((string) file_get_contents($f), true)['count'] : null]);
} elseif ($case === 'new-empty-file') {
    $f = $name('b');
    touch($f);                                      // made by a request that has not locked it yet
    wv_rate_sweep($data, $now);
    $keptWhileNew = is_file($f);
    touch($f, $now - 120);                          // left lying: nobody is about to write it
    wv_rate_sweep($data, $now + 60);
    $out(['keptWhileNew' => $keptWhileNew, 'goneWhenOld' => !is_file($f)]);
} elseif ($case === 'odd-entry') {
    mkdir($folder . '/folder.json');
    file_put_contents($name('c'), '{"count":');     // cut short while being written, long ago
    touch($name('c'), $now - 120);
    $spent($name('d'));
    wv_rate_sweep($data, $now);
    $out(['spentGone' => !is_file($name('d')), 'cutShortGone' => !is_file($name('c')), 'folderLeft' => is_dir($folder . '/folder.json')]);
} elseif ($case === 'not-for-every-request') {
    wv_rate_sweep($data, $now);
    $spent($name('e'));
    wv_rate_sweep($data, $now + WV_SWEEP_EVERY - 1);
    $keptMeanwhile = is_file($name('e'));
    wv_rate_sweep($data, $now + WV_SWEEP_EVERY);
    $out(['keptMeanwhile' => $keptMeanwhile, 'goneAfterHalfAMinute' => !is_file($name('e'))]);
} elseif ($case === 'many-at-once') {
    if (!function_exists('pcntl_fork')) { $out(['skipped' => 'no pcntl']); exit; }
    $rounds = (int) ($argv[4] ?? 100);
    $max = 3; $senders = 8; $sweepers = 4;
    $over = 0; $worst = 0; $faults = 0;
    $mark = $folder . '/.swept';
    for ($r = 0; $r < $rounds; $r++) {
        $key = 'enquiries:203.0.113.' . ($r % 250);
        $file = $folder . '/' . substr(hash_hmac('sha256', $key, wv_secret($data)), 0, 32) . '.json';
        $spent($file);                              // the sender's last window has just ended
        $results = $data . '/round';
        @mkdir($results);
        $start = microtime(true) + 0.02;
        $children = [];
        for ($p = 0; $p < $senders + $sweepers; $p++) {
            $pid = pcntl_fork();
            if ($pid === 0) {
                while (microtime(true) < $start) usleep(100);
                try {
                    if ($p < $senders) {
                        @unlink($mark);             // the worst case: every request sweeps
                        file_put_contents("$results/$p", wv_rate_check($data, $key, $max, 600)['allowed'] ? '1' : '0');
                    } else {
                        for ($i = 0; $i < 6; $i++) { @unlink($mark); wv_rate_sweep($data, time()); }
                    }
                } catch (Throwable $e) {
                    file_put_contents("$results/fault.$p", $e->getMessage());
                }
                exit(0);
            }
            $children[] = $pid;
        }
        foreach ($children as $pid) pcntl_waitpid($pid, $status);
        $allowed = 0;
        for ($p = 0; $p < $senders; $p++) $allowed += (int) @file_get_contents("$results/$p");
        $faults += count(glob("$results/fault.*") ?: []);
        if ($allowed > $max) { $over++; $worst = max($worst, $allowed); }
        array_map('unlink', glob("$results/*") ?: []);
        @unlink($file);
    }
    $out(['rounds' => $rounds, 'overTheLimit' => $over, 'worst' => $worst, 'faults' => $faults]);
} else {
    fwrite(STDERR, "unknown case\n");
    exit(2);
}
