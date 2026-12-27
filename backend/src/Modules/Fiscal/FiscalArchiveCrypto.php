<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use RuntimeException;
use ZipArchive;

/**
 * Cifrado autenticado AES-256-GCM (ext-openssl nativo) y empaquetado ZIP con manifiesto SHA-256
 * para el Archivo Historico Fiscal de 10 anos (FIS-07).
 *
 * Formato binario cifrado:
 *   [5 bytes magic "MSTR1"] + [12 bytes IV] + [16 bytes GCM Tag] + [ciphertext]
 */
final class FiscalArchiveCrypto
{
    private const string MAGIC = 'MSTR1';
    private const string CIPHER = 'aes-256-gcm';
    private const int IV_LEN = 12;
    private const int TAG_LEN = 16;

    public static function encryptBytes(string $plaintext, string $secretPassphrase): string
    {
        if ($secretPassphrase === '') {
            throw new RuntimeException('Clave de cifrado de archivo historico fiscal vacia.');
        }

        $key = hash('sha256', $secretPassphrase, true);
        $iv = random_bytes(self::IV_LEN);
        $tag = '';

        $ciphertext = openssl_encrypt($plaintext, self::CIPHER, $key, OPENSSL_RAW_DATA, $iv, $tag, '', self::TAG_LEN);
        if ($ciphertext === false || strlen($tag) !== self::TAG_LEN) {
            throw new RuntimeException('No se pudo cifrar el paquete fiscal con AES-256-GCM.');
        }

        return self::MAGIC . $iv . $tag . $ciphertext;
    }

    public static function decryptBytes(string $blob, string $secretPassphrase): string
    {
        $minLen = strlen(self::MAGIC) + self::IV_LEN + self::TAG_LEN;
        if (strlen($blob) < $minLen || substr($blob, 0, strlen(self::MAGIC)) !== self::MAGIC) {
            throw new RuntimeException('Formato de paquete fiscal cifrado invalido.');
        }

        $offset = strlen(self::MAGIC);
        $iv = substr($blob, $offset, self::IV_LEN);
        $tag = substr($blob, $offset + self::IV_LEN, self::TAG_LEN);
        $ciphertext = substr($blob, $offset + self::IV_LEN + self::TAG_LEN);
        $key = hash('sha256', $secretPassphrase, true);

        $plaintext = openssl_decrypt($ciphertext, self::CIPHER, $key, OPENSSL_RAW_DATA, $iv, $tag);
        if ($plaintext === false) {
            throw new RuntimeException('Fallo la verificacion criptografica AES-256-GCM: archivo alterado o clave incorrecta.');
        }

        return $plaintext;
    }

    /**
     * Empaqueta archivos virtuales en un ZIP en disco junto a un archivo manifest.json con hashes SHA-256.
     *
     * @param array<string, string> $entriesByPath Mapa de nombre interno en ZIP => contenido exacto
     * @param array<string, mixed> $meta
     * @return array{zip_bytes: string, manifiesto: array<string, mixed>}
     */
    public static function buildVerifiableZip(array $entriesByPath, array $meta): array
    {
        if (!class_exists(ZipArchive::class)) {
            throw new RuntimeException('La extension PHP zip es requerida para generar archivos historicos.');
        }

        $tmpFile = tempnam(sys_get_temp_dir(), 'mostra_fis_');
        if ($tmpFile === false) {
            throw new RuntimeException('No se pudo crear archivo temporal para empaquetado fiscal.');
        }

        $fileHashes = [];
        ksort($entriesByPath);
        foreach ($entriesByPath as $name => $content) {
            $fileHashes[$name] = [
                'bytes' => strlen($content),
                'sha256' => hash('sha256', $content),
            ];
        }

        $manifest = [
            'formato' => 'MOSTRA-ARCHIVO-FISCAL-V1',
            'normativa' => 'SNAT/2026/00093',
            'generado_en' => (new \DateTimeImmutable('now'))->format(\DateTimeInterface::ATOM),
            'metadata' => $meta,
            'archivos' => $fileHashes,
        ];
        $manifestJson = json_encode($manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);

        $zip = new ZipArchive();
        if ($zip->open($tmpFile, ZipArchive::OVERWRITE) !== true) {
            @unlink($tmpFile);
            throw new RuntimeException('No se pudo abrir contenedor ZIP.');
        }

        foreach ($entriesByPath as $name => $content) {
            $zip->addFromString($name, $content);
        }
        $zip->addFromString('manifest.json', $manifestJson);
        $zip->close();

        $zipBytes = file_get_contents($tmpFile);
        @unlink($tmpFile);
        if ($zipBytes === false) {
            throw new RuntimeException('No se pudo leer el paquete ZIP generado.');
        }

        return [
            'zip_bytes' => $zipBytes,
            'manifiesto' => $manifest,
        ];
    }
}
