<?php
declare(strict_types=1);

/**
 * Tiny JSON file store with exclusive locking (safe for shared hosting,
 * no database needed). Never stores document content.
 */
final class Store
{
    public static function path(string $name): string
    {
        $name = preg_replace('/[^A-Za-z0-9_\-.]/', '_', $name);
        return storage_dir() . '/' . $name;
    }

    public static function read(string $name, array $default = []): array
    {
        $file = self::path($name);
        if (!is_file($file)) {
            return $default;
        }
        $raw = @file_get_contents($file);
        $data = is_string($raw) ? json_decode($raw, true) : null;
        return is_array($data) ? $data : $default;
    }

    /**
     * Atomically read-modify-write a JSON file.
     * @param callable(array):array $fn
     */
    public static function update(string $name, callable $fn, array $default = []): array
    {
        $file = self::path($name);
        $dir = dirname($file);
        if (!is_dir($dir)) {
            @mkdir($dir, 0700, true);
        }
        $fh = @fopen($file, 'c+');
        if ($fh === false) {
            throw new RuntimeException('storage_not_writable');
        }
        try {
            flock($fh, LOCK_EX);
            $raw = stream_get_contents($fh);
            $data = $raw ? json_decode($raw, true) : null;
            if (!is_array($data)) {
                $data = $default;
            }
            $new = $fn($data);
            ftruncate($fh, 0);
            rewind($fh);
            fwrite($fh, json_encode($new, JSON_UNESCAPED_SLASHES));
            fflush($fh);
            flock($fh, LOCK_UN);
            @chmod($file, 0600);
            return $new;
        } finally {
            fclose($fh);
        }
    }

    public static function write(string $name, array $data): void
    {
        self::update($name, static fn () => $data);
    }
}
