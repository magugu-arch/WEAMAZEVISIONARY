<?php
/**
 * Where enquiries live: one private JSON file each, the same record the Node.js server
 * keeps. The folder is outside public_html whenever the hosting allows it, so it survives
 * re-uploads of the site and can never be opened in a browser.
 */
if (!defined('WV_API')) { http_response_code(404); exit; }

const WV_REFERENCE_RE = '/^WV-(?:ENQ|MSG|CALL|PTR)-\d{4}-[2-9A-HJ-NP-Z]{6}\z/';

/** The private data folder, created on first use. Null when nothing can be written. */
function wv_data_dir(array $cfg): ?string
{
    static $found = false;
    if ($found !== false) return $found;
    $candidates = [];
    if (!empty($cfg['data_dir']) && is_string($cfg['data_dir'])) $candidates[] = rtrim($cfg['data_dir'], '/\\');
    $candidates[] = dirname(WV_API_DIR, 2) . '/weamaze-visionary-data'; // next to public_html
    $candidates[] = WV_API_DIR . '/data';                               // last resort: inside the site, locked below
    foreach ($candidates as $dir) {
        if (wv_prepare_dir($dir)) return $found = $dir;
    }
    return $found = null;
}

function wv_prepare_dir(string $dir): bool
{
    try {
        foreach (['', '/leads', '/idempotency', '/ratelimit', '/outbox', '/log'] as $sub) {
            $d = $dir . $sub;
            if (!@is_dir($d) && !@mkdir($d, 0700, true) && !@is_dir($d)) return false;
        }
        if (!@is_writable($dir . '/leads')) return false;
        // Two locks in case the folder is ever inside the website: the server refuses to
        // serve it, and it lists nothing.
        if (!is_file($dir . '/.htaccess')) {
            @file_put_contents($dir . '/.htaccess', "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n");
        }
        if (!is_file($dir . '/index.html')) @file_put_contents($dir . '/index.html', '');
        return true;
    } catch (Throwable $e) {
        return false;
    }
}

/** Writes a whole file or nothing: a crash can never leave half an enquiry behind. */
function wv_write_file(string $file, string $content): void
{
    $tmp = $file . '.' . bin2hex(random_bytes(6)) . '.tmp';
    if (@file_put_contents($tmp, $content, LOCK_EX) !== strlen($content)) {
        @unlink($tmp);
        throw new RuntimeException('write failed');
    }
    @chmod($tmp, 0600);
    if (!@rename($tmp, $file)) {
        @unlink($tmp);
        throw new RuntimeException('rename failed');
    }
}

/** A random key kept with the data, so stored fingerprints of visitor addresses cannot be reversed. */
function wv_secret(string $dir): string
{
    $file = $dir . '/secret.key';
    $key = @file_get_contents($file);
    if (is_string($key) && strlen($key) >= 32) return $key;
    $key = bin2hex(random_bytes(32));
    @file_put_contents($file, $key, LOCK_EX);
    @chmod($file, 0600);
    $again = @file_get_contents($file);
    return is_string($again) && strlen($again) >= 32 ? $again : $key;
}

/**
 * Counts one more request for $key in the current time window. The visitor's address is
 * never written down: only a keyed fingerprint, deleted soon after the window ends.
 */
function wv_rate_check(string $dir, string $key, int $max, int $window): array
{
    $now = time();
    // Spent fingerprints go first, so none outlives its window for long.
    wv_rate_sweep($dir, $now);
    $file = $dir . '/ratelimit/' . substr(hash_hmac('sha256', $key, wv_secret($dir)), 0, 32) . '.json';
    $fh = false;
    // The sweep of another request may delete a spent file between opening and locking it: a
    // count written to a deleted file would be lost, so the file is opened again until it is
    // the one on disk. A new file is never taken away (see the sweep), so a second try is enough.
    for ($try = 0; $try < 4; $try++) {
        $fh = @fopen($file, 'c+');
        if ($fh === false) return ['allowed' => true, 'retryAfter' => 1];
        flock($fh, LOCK_EX);
        clearstatcache(true, $file);
        $open = @fstat($fh);
        if (is_array($open) && $open['ino'] === @fileinode($file)) break;
        flock($fh, LOCK_UN);
        fclose($fh);
        $fh = false;
    }
    if ($fh === false) return ['allowed' => true, 'retryAfter' => 1];
    $bucket = null;
    try {
        $raw = stream_get_contents($fh);
        $bucket = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        if (!is_array($bucket) || !isset($bucket['count'], $bucket['resetAt']) || (int) $bucket['resetAt'] <= $now) {
            $bucket = ['count' => 0, 'resetAt' => $now + $window];
        }
        $bucket['count'] = (int) $bucket['count'] + 1;
        rewind($fh);
        ftruncate($fh, 0);
        fwrite($fh, (string) json_encode($bucket));
        fflush($fh);
    } finally {
        flock($fh, LOCK_UN);
        fclose($fh);
    }
    @chmod($file, 0600);
    return ['allowed' => $bucket['count'] <= $max, 'retryAfter' => max(1, (int) $bucket['resetAt'] - $now)];
}

/** Seconds between two sweeps. A sweep opens every fingerprint, so it is not done for every request. */
const WV_SWEEP_EVERY = 30;
/** Seconds after which a fingerprint file that holds nothing readable is taken for abandoned. */
const WV_SWEEP_EMPTY_AFTER = 60;

/**
 * Deletes every fingerprint whose time window has passed. Called on each request to the form
 * handler that counts or may send (an enquiry, a visit to Book a call, the health check), and
 * done at most once in half a minute: a fingerprint is gone at the first of those requests
 * that comes half a minute or more after the sweep before it, so within half a minute of its
 * window's end on a site with visitors (the window is ten minutes for a visitor).
 */
function wv_rate_sweep(string $dir, int $now): void
{
    $mark = $dir . '/ratelimit/.swept';
    clearstatcache(true, $mark);
    $last = @filemtime($mark);
    if (is_int($last) && $last <= $now && $now - $last < WV_SWEEP_EVERY) return;
    @touch($mark, $now);
    foreach ((array) @glob($dir . '/ratelimit/*.json') as $f) {
        if (!is_string($f) || !is_file($f)) continue;
        $fh = @fopen($f, 'r');
        if ($fh === false) continue;
        try {
            wv_rate_sweep_file($f, $fh, $now);
        } finally {
            fclose($fh);
        }
    }
}

/**
 * One fingerprint file, already opened as $fh: deleted if its window has passed. A file
 * another request is using at this moment is left for the next sweep.
 */
function wv_rate_sweep_file(string $f, $fh, int $now): void
{
    if (!flock($fh, LOCK_EX | LOCK_NB)) return;
    try {
        // Between opening the file and locking it, another request may have deleted it and a
        // third made a new one under the same name. Only the file that is on disk under this
        // name is read and deleted: while it is locked here nobody else can replace it.
        clearstatcache(true, $f);
        $open = @fstat($fh);
        if (!is_array($open) || $open['ino'] !== @fileinode($f)) return;
        $raw = @stream_get_contents($fh);
        $bucket = is_string($raw) && $raw !== '' ? json_decode($raw, true) : null;
        // Nothing readable in it: it may be the new file of a request that has opened it and
        // not locked it yet, so it is left alone unless it has been lying there for a while.
        $spent = is_array($bucket) && isset($bucket['resetAt'])
            ? (int) $bucket['resetAt'] <= $now
            : (int) $open['mtime'] < $now - WV_SWEEP_EMPTY_AFTER;
        if ($spent) @unlink($f);
    } finally {
        flock($fh, LOCK_UN);
    }
}

function wv_new_reference(string $type): string
{
    $prefix = $type === 'partnership' ? 'WV-PTR' : ($type === 'call-request' ? 'WV-CALL' : ($type === 'general' ? 'WV-MSG' : 'WV-ENQ'));
    $alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
    $code = '';
    foreach (str_split(random_bytes(6)) as $b) $code .= $alphabet[ord($b) % 32];
    return $prefix . '-' . gmdate('Y') . '-' . $code;
}

function wv_pipeline(string $type): string
{
    return $type === 'partnership' ? 'partners' : ($type === 'general' ? 'general' : 'projects');
}

function wv_idem_file(string $dir, string $key): string
{
    return $dir . '/idempotency/' . hash('sha256', $key) . '.json';
}

/** The earlier submission made with this one-off key, if any. */
function wv_idem_find(string $dir, string $key): ?array
{
    $raw = @file_get_contents(wv_idem_file($dir, $key));
    if (!is_string($raw) || $raw === '') return null;
    $v = json_decode($raw, true);
    if (!is_array($v) || !isset($v['reference'], $v['bodyHash']) || !is_string($v['reference']) || !is_string($v['bodyHash'])) return null;
    return preg_match(WV_REFERENCE_RE, $v['reference']) === 1 ? ['reference' => $v['reference'], 'bodyHash' => $v['bodyHash']] : null;
}

function wv_lead_file(string $dir, string $reference): string
{
    if (preg_match(WV_REFERENCE_RE, $reference) !== 1) throw new RuntimeException('bad reference');
    return $dir . '/leads/' . $reference . '.json';
}

function wv_lead_get(string $dir, string $reference): ?array
{
    try {
        $raw = @file_get_contents(wv_lead_file($dir, $reference));
    } catch (Throwable $e) {
        return null;
    }
    if (!is_string($raw) || $raw === '') return null;
    $v = json_decode($raw, true);
    return is_array($v) ? $v : null;
}

function wv_lead_encode(array $lead): string
{
    return json_encode($lead, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n";
}

/**
 * Stores a new enquiry. The one-off key is claimed first, in a single step that only one
 * request can win, so a double tap never creates two enquiries.
 * Returns 'created', or 'duplicate' when another request with the same key got there first.
 */
function wv_lead_save(string $dir, array $lead, string $key, string $bodyHash): string
{
    $idem = wv_idem_file($dir, $key);
    $fh = @fopen($idem, 'x');
    if ($fh === false) {
        if (is_file($idem)) return 'duplicate';
        throw new RuntimeException('cannot claim key');
    }
    try {
        $claim = (string) json_encode(['reference' => $lead['reference'], 'bodyHash' => $bodyHash]);
        if (fwrite($fh, $claim) !== strlen($claim)) throw new RuntimeException('claim write failed');
        fflush($fh);
        fclose($fh);
        $fh = null;
        @chmod($idem, 0600);
        $file = wv_lead_file($dir, $lead['reference']);
        if (is_file($file)) throw new RuntimeException('reference in use');
        wv_write_file($file, wv_lead_encode($lead));
    } catch (Throwable $e) {
        if (is_resource($fh)) fclose($fh);
        @unlink($idem);
        throw $e;
    }
    return 'created';
}

/**
 * Records what happened to the studio's email for a stored enquiry. The file is read as
 * objects, not arrays, so nothing else in it changes shape when it is written back.
 */
function wv_lead_mark(string $dir, string $reference, string $operatorEmail): void
{
    try {
        $file = wv_lead_file($dir, $reference);
        $lead = json_decode((string) @file_get_contents($file), false);
        if (!($lead instanceof stdClass) || !isset($lead->downstream) || !($lead->downstream instanceof stdClass)) return;
        $lead->downstream->operatorEmail = $operatorEmail;
        wv_write_file($file, json_encode($lead, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n");
    } catch (Throwable $e) {
        wv_log($dir, 'warn', 'lead.mark_failed', ['reference' => $reference]);
    }
}
