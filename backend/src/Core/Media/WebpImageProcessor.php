<?php

declare(strict_types=1);

namespace PosCore\Core\Media;

use finfo;
use PosCore\Core\Exceptions\ValidationException;

/**
 * Procesador y almacenamiento local en disco para imagenes WebP (cero BLOB en MariaDB).
 * Soporta blobs WebP pre-redimensionados desde el cliente y conversion servidor via GD cuando esta disponible.
 */
final class WebpImageProcessor
{
    private const int MAX_BYTES = 5 * 1024 * 1024; // 5 MB
    private const array ALLOWED_MIMES = ['image/webp', 'image/jpeg', 'image/png'];

    private readonly string $publicRoot;

    public function __construct(?string $publicRoot = null)
    {
        $this->publicRoot = rtrim($publicRoot ?? (dirname(__DIR__, 3) . '/public'), '/');
    }

    /**
     * Procesa y guarda versiones thumb (160px) y large (600px) en formato WebP.
     *
     * @param array<string, mixed>|null $imageFile
     * @param array<string, mixed>|null $thumbFile
     * @param array<string, mixed>|null $largeFile
     * @return array{thumb_path: string, large_path: string}
     */
    public function storeProductVariants(
        string $folder,
        ?array $imageFile = null,
        ?array $thumbFile = null,
        ?array $largeFile = null,
    ): array {
        $cleanFolder = trim($folder, '/');
        $targetDir = $this->publicRoot . '/uploads/' . $cleanFolder;
        $this->ensureDirectory($targetDir);

        $baseId = bin2hex(random_bytes(12));
        $thumbRel = "/uploads/{$cleanFolder}/{$baseId}_thumb.webp";
        $largeRel = "/uploads/{$cleanFolder}/{$baseId}_large.webp";
        $thumbAbs = $this->publicRoot . $thumbRel;
        $largeAbs = $this->publicRoot . $largeRel;

        // Caso 1: Frontend envio ambos blobs WebP ya redimensionados (160px y 600px)
        if ($thumbFile !== null && $largeFile !== null) {
            $this->saveSingleVariant($thumbFile, $thumbAbs, 160);
            try {
                $this->saveSingleVariant($largeFile, $largeAbs, 600);
            } catch (\Throwable $e) {
                if (is_file($thumbAbs)) {
                    @unlink($thumbAbs);
                }
                throw $e;
            }

            return [
                'thumb_path' => $thumbRel,
                'large_path' => $largeRel,
            ];
        }

        // Caso 2: Se envio un unico archivo ('image')
        $source = $imageFile ?? $largeFile ?? $thumbFile;
        if ($source === null) {
            throw new ValidationException(
                message: 'Debe adjuntar una imagen valida en formato WebP, JPEG o PNG.',
                details: ['campo' => 'image'],
            );
        }

        $this->saveSingleVariant($source, $thumbAbs, 160);
        $this->saveSingleVariant($source, $largeAbs, 600);

        return [
            'thumb_path' => $thumbRel,
            'large_path' => $largeRel,
        ];
    }

    /**
     * Guarda una sola imagen WebP (ej. logotipo de comercio o miniatura de categoria).
     *
     * @param array<string, mixed>|null $file
     */
    public function storeSingleWebp(string $folder, ?array $file, int $maxDimension = 320): string
    {
        if ($file === null) {
            throw new ValidationException(
                message: 'Debe seleccionar una imagen valida.',
                details: ['campo' => 'image'],
            );
        }

        $cleanFolder = trim($folder, '/');
        $targetDir = $this->publicRoot . '/uploads/' . $cleanFolder;
        $this->ensureDirectory($targetDir);

        $baseId = bin2hex(random_bytes(12));
        $relativePath = "/uploads/{$cleanFolder}/{$baseId}.webp";
        $absolutePath = $this->publicRoot . $relativePath;

        $this->saveSingleVariant($file, $absolutePath, $maxDimension);

        return $relativePath;
    }

    public function deleteRelativePath(?string $relativePath): void
    {
        if ($relativePath === null || !str_starts_with($relativePath, '/uploads/')) {
            return;
        }

        $candidate = realpath($this->publicRoot . $relativePath);
        $uploadsRoot = realpath($this->publicRoot . '/uploads');

        if (
            $candidate !== false
            && $uploadsRoot !== false
            && str_starts_with($candidate, $uploadsRoot . DIRECTORY_SEPARATOR)
            && is_file($candidate)
        ) {
            @unlink($candidate);
        }
    }

    /**
     * @param array<string, mixed> $file
     */
    private function saveSingleVariant(array $file, string $destinationAbs, int $maxDimension): void
    {
        $error = (int) ($file['error'] ?? UPLOAD_ERR_NO_FILE);
        if ($error !== UPLOAD_ERR_OK) {
            throw new ValidationException(
                message: 'Error al recibir el archivo de imagen.',
                details: ['upload_error' => $error],
            );
        }

        $tmpPath = (string) ($file['tmp_name'] ?? '');
        $size = (int) ($file['size'] ?? 0);

        if ($tmpPath === '' || !is_file($tmpPath) || $size <= 0) {
            throw new ValidationException('El archivo de imagen esta vacio o no es legible.');
        }

        if ($size > self::MAX_BYTES) {
            throw new ValidationException('La imagen supera el limite permitido de 5 MB.');
        }

        $mime = $this->detectMime($tmpPath);
        if (!in_array($mime, self::ALLOWED_MIMES, true)) {
            throw new ValidationException(
                message: 'Formato de imagen no soportado. Use WebP, JPEG o PNG.',
                details: ['mime' => $mime],
            );
        }

        if ($this->canUseGdWebp()) {
            $this->convertWithGd($tmpPath, $mime, $destinationAbs, $maxDimension);
            return;
        }

        if ($mime !== 'image/webp') {
            throw new ValidationException(
                message: 'El servidor no tiene la extension PHP GD activa para convertir JPEG/PNG. Envie la imagen en formato WebP.',
                details: ['mime' => $mime],
            );
        }

        $bytes = file_get_contents($tmpPath);
        if ($bytes === false || !$this->hasWebpMagicHeader($bytes)) {
            throw new ValidationException('El archivo no corresponde a una imagen WebP valida.');
        }

        if (file_put_contents($destinationAbs, $bytes) === false) {
            throw new ValidationException('No fue posible guardar la imagen en disco local.');
        }
    }

    private function detectMime(string $filePath): string
    {
        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $detected = $finfo->file($filePath);
        return is_string($detected) ? $detected : 'application/octet-stream';
    }

    private function hasWebpMagicHeader(string $bytes): bool
    {
        return strlen($bytes) >= 12
            && substr($bytes, 0, 4) === 'RIFF'
            && substr($bytes, 8, 4) === 'WEBP';
    }

    private function canUseGdWebp(): bool
    {
        return extension_loaded('gd')
            && function_exists('imagewebp')
            && function_exists('imagecreatefromstring');
    }

    private function convertWithGd(string $sourcePath, string $mime, string $destinationAbs, int $maxDimension): void
    {
        $raw = file_get_contents($sourcePath);
        if ($raw === false) {
            throw new ValidationException('No se pudo leer el archivo de imagen recibido.');
        }

        $src = @imagecreatefromstring($raw);
        if ($src === false) {
            throw new ValidationException(
                message: 'La imagen proporcionada esta corrupta o no se pudo decodificar.',
                details: ['mime' => $mime],
            );
        }

        $origW = imagesx($src);
        $origH = imagesy($src);

        if ($origW <= 0 || $origH <= 0) {
            imagedestroy($src);
            throw new ValidationException('Dimensiones de imagen invalidas.');
        }

        $scale = min(1.0, $maxDimension / max($origW, $origH));
        $newW = max(1, (int) round($origW * $scale));
        $newH = max(1, (int) round($origH * $scale));

        $dst = imagecreatetruecolor($newW, $newH);
        imagealphablending($dst, false);
        imagesavealpha($dst, true);
        $transparent = imagecolorallocatealpha($dst, 0, 0, 0, 127);
        imagefilledrectangle($dst, 0, 0, $newW, $newH, $transparent);
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $newW, $newH, $origW, $origH);

        $saved = imagewebp($dst, $destinationAbs, 82);
        imagedestroy($src);
        imagedestroy($dst);

        if (!$saved) {
            throw new ValidationException('No fue posible generar la imagen WebP en disco.');
        }
    }

    private function ensureDirectory(string $dir): void
    {
        if (!is_dir($dir) && !mkdir($dir, 0775, true) && !is_dir($dir)) {
            throw new ValidationException('No fue posible crear el directorio de almacenamiento de imagenes.');
        }
    }
}
