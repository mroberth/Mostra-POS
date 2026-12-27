<?php

declare(strict_types=1);

namespace PosCore\Modules\Migration;

use finfo;
use PosCore\Core\Money\Decimal;
use PosCore\Core\Text\SearchNormalizer;

/**
 * Mapeo puro e idempotente de entidades desde uniCenta oPOS (3.x/4.x) hacia Mostra (MIG-01).
 * Cero punto flotante para dinero: toda conversion y redondeo usa bcmath / Decimal.
 */
final class UnicentaMapper
{
    private const array ALLOWED_DOC_TYPES = ['V', 'E', 'J', 'G', 'P'];

    /**
     * Normaliza un numero decimal crudo de uniCenta (que puede venir en formato float/double string o cientifico).
     */
    public static function normalizeLegacyDecimal(mixed $raw, int $scale): string
    {
        if ($raw === null || $raw === '') {
            return bcadd('0', '0', $scale);
        }

        $str = str_replace(',', '.', trim((string) $raw));
        if ($str === '' || !is_numeric($str)) {
            return bcadd('0', '0', $scale);
        }

        // Si viene en notacion cientifica (ej. 1E-5), convertir sin perdida usando sprintf
        if (str_contains(strtolower($str), 'e')) {
            $str = rtrim(rtrim(sprintf('%.10f', (float) $str), '0'), '.');
            if ($str === '' || $str === '-0') {
                return bcadd('0', '0', $scale);
            }
        }

        $negative = str_starts_with($str, '-');
        $unsigned = ltrim($str, '+-');
        if (preg_match('/^\d+(\.\d+)?$/', $unsigned) !== 1) {
            return bcadd('0', '0', $scale);
        }

        $value = $negative && bccomp($unsigned, '0', $scale + 4) !== 0
            ? '-' . $unsigned
            : $unsigned;

        return Decimal::roundHalfUp($value, $scale);
    }

    /**
     * Mapea una fila de `customers` de uniCenta oPOS hacia `clientes` de Mostra.
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function mapCustomer(array $row): array
    {
        $legacyId = trim((string) ($row['ID'] ?? $row['id'] ?? ''));
        $rawDoc = (string) ($row['TAXID'] ?? $row['taxid'] ?? $row['SEARCHKEY'] ?? $row['searchkey'] ?? '');
        [$docType, $docNumber] = self::parseVenezuelanDocument($rawDoc, $legacyId);

        $name = trim((string) ($row['NAME'] ?? $row['name'] ?? ''));
        if ($name === '') {
            $name = 'Cliente migrado ' . $docNumber;
        }
        $name = mb_substr($name, 0, 160, 'UTF-8');

        $phone = self::cleanOptional($row['PHONE'] ?? $row['phone'] ?? $row['PHONE2'] ?? null, 30);
        $email = self::cleanOptional($row['EMAIL'] ?? $row['email'] ?? null, 120);
        $addressParts = array_filter([
            trim((string) ($row['ADDRESS'] ?? $row['address'] ?? '')),
            trim((string) ($row['ADDRESS2'] ?? $row['address2'] ?? '')),
            trim((string) ($row['CITY'] ?? $row['city'] ?? '')),
        ], static fn(string $p): bool => $p !== '');
        $address = $addressParts !== [] ? mb_substr(implode(', ', $addressParts), 0, 255, 'UTF-8') : null;

        $maxDebt = self::normalizeLegacyDecimal($row['MAXDEBT'] ?? $row['maxdebt'] ?? '0', 2);
        if (Decimal::isNegative($maxDebt, 2)) {
            $maxDebt = '0.00';
        }

        $visible = $row['VISIBLE'] ?? $row['visible'] ?? 1;
        $active = (int) $visible === 1 || $visible === true || strtolower((string) $visible) === 'true';

        return [
            'legacy_id' => $legacyId !== '' ? mb_substr($legacyId, 0, 255, 'UTF-8') : null,
            'tipo_documento' => $docType,
            'numero_documento' => $docNumber,
            'nombre' => $name,
            'telefono' => $phone,
            'correo' => $email !== null && filter_var($email, FILTER_VALIDATE_EMAIL) !== false ? $email : null,
            'direccion' => $address,
            'limite_credito_usd' => $maxDebt,
            'dias_credito' => Decimal::isPositive($maxDebt, 2) ? 15 : 0,
            'activo' => $active,
        ];
    }

    /**
     * Extrae prefijo V/E/J/G/P y numero de documento sin guiones ni espacios.
     *
     * @return array{0: string, 1: string}
     */
    public static function parseVenezuelanDocument(string $raw, string $fallbackSeed = ''): array
    {
        $upper = strtoupper(trim($raw));
        $compact = preg_replace('/[^A-Z0-9]/', '', $upper) ?? '';

        if ($compact !== '' && in_array($compact[0], self::ALLOWED_DOC_TYPES, true) && strlen($compact) >= 6) {
            $digits = substr($compact, 1);
            return [$compact[0], mb_substr($digits, 0, 20)];
        }

        $digitsOnly = preg_replace('/\D/', '', $compact) ?? '';
        if ($digitsOnly !== '' && strlen($digitsOnly) >= 5) {
            return ['V', mb_substr($digitsOnly, 0, 20)];
        }

        // Respaldo deterministico e idempotente para clientes legacy sin cedula/RIF
        $hash = strtoupper(substr(hash('sha256', $fallbackSeed !== '' ? $fallbackSeed : $upper), 0, 10));
        return ['V', 'LEG' . $hash];
    }

    /**
     * Mapea una fila de `categories` de uniCenta hacia `categorias` de Mostra.
     *
     * @param array<string, mixed> $row
     * @return array<string, mixed>
     */
    public static function mapCategory(array $row, int $order = 0): array
    {
        $legacyId = trim((string) ($row['ID'] ?? $row['id'] ?? ''));
        $parentLegacyId = trim((string) ($row['PARENTID'] ?? $row['parentid'] ?? ''));
        $name = trim((string) ($row['NAME'] ?? $row['name'] ?? 'Sin categoria'));

        return [
            'legacy_id' => $legacyId,
            'parent_legacy_id' => $parentLegacyId !== '' ? $parentLegacyId : null,
            'nombre' => mb_substr($name !== '' ? $name : 'Sin categoria', 0, 120, 'UTF-8'),
            'orden' => $order,
            'activo' => true,
        ];
    }

    /**
     * Mapea una fila de `products` de uniCenta hacia `productos` de Mostra.
     *
     * @param array<string, mixed> $row
     * @param 'usd'|'ves' $sourcePriceCurrency Si uniCenta guardaba precios en VES, se convierte con bcvRate
     * @return array<string, mixed>
     */
    public static function mapProduct(
        array $row,
        int $resolvedTaxId,
        ?int $resolvedCategoryId,
        string $sourcePriceCurrency = 'usd',
        string $bcvRate = '1.0000',
    ): array {
        $legacyId = trim((string) ($row['ID'] ?? $row['id'] ?? ''));
        $rawRef = trim((string) ($row['REFERENCE'] ?? $row['reference'] ?? ''));
        $rawCode = trim((string) ($row['CODE'] ?? $row['code'] ?? ''));
        $name = trim((string) ($row['NAME'] ?? $row['name'] ?? 'Producto migrado'));
        $name = mb_substr($name !== '' ? $name : 'Producto migrado', 0, 180, 'UTF-8');

        $sku = $rawRef !== '' ? mb_substr($rawRef, 0, 64, 'UTF-8') : ('LEG-' . strtoupper(substr(hash('sha256', $legacyId), 0, 12)));
        $barcode = $rawCode !== '' ? mb_substr($rawCode, 0, 64, 'UTF-8') : null;

        $costRaw = self::normalizeLegacyDecimal($row['PRICEBUY'] ?? $row['pricebuy'] ?? $row['STOCKCOST'] ?? '0', Decimal::RATE_SCALE);
        $priceRaw = self::normalizeLegacyDecimal($row['PRICESELL'] ?? $row['pricesell'] ?? '0', Decimal::RATE_SCALE);

        if (Decimal::isNegative($costRaw, Decimal::RATE_SCALE)) {
            $costRaw = '0.0000';
        }
        if (Decimal::isNegative($priceRaw, Decimal::RATE_SCALE)) {
            $priceRaw = '0.0000';
        }

        if (strtolower($sourcePriceCurrency) === 'ves' && Decimal::isPositive($bcvRate, Decimal::RATE_SCALE)) {
            $costUsd = Decimal::toUsd($costRaw, $bcvRate, Decimal::RATE_SCALE);
            $priceUsd = Decimal::toUsd($priceRaw, $bcvRate, Decimal::RATE_SCALE);
        } else {
            $costUsd = $costRaw;
            $priceUsd = $priceRaw;
        }

        $isService = (int) ($row['ISSERVICE'] ?? $row['isservice'] ?? 0) === 1;
        $isScale = (int) ($row['ISSCALE'] ?? $row['isscale'] ?? 0) === 1;

        return [
            'legacy_id' => $legacyId,
            'categoria_id' => $resolvedCategoryId,
            'impuesto_id' => $resolvedTaxId,
            'sku' => $sku,
            'codigo_barras' => $barcode,
            'nombre' => $name,
            'texto_busqueda' => SearchNormalizer::buildProductSearchText($sku, $barcode, $name),
            'unidad_medida' => $isScale ? 'KG' : 'UND',
            'permite_cantidad_decimal' => $isScale,
            'costo_usd' => $costUsd,
            'precio_detal_usd' => $priceUsd,
            'controla_inventario' => !$isService,
            'activo' => true,
        ];
    }

    /**
     * Resuelve el impuesto de Mostra a partir de la tasa de uniCenta (0.16 -> 16%, 0.08 -> 8%, 0 -> exento).
     *
     * @param list<array{id: int, tasa: string}> $mostraTaxes
     */
    public static function matchTaxIdFromLegacyRate(mixed $legacyRate, array $mostraTaxes, int $fallbackTaxId): int
    {
        $rateStr = self::normalizeLegacyDecimal($legacyRate, 4);
        // En uniCenta RATE suele ser fraccion (0.1600), pero algunos comercios cargan porcentaje (16.0000)
        $percent = Decimal::greaterThan($rateStr, '1.0000', 4)
            ? $rateStr
            : Decimal::mul($rateStr, '100', 4);

        foreach ($mostraTaxes as $tax) {
            if (Decimal::equals($percent, (string) $tax['tasa'], 2)) {
                return (int) $tax['id'];
            }
        }
        return $fallbackTaxId;
    }

    /**
     * Extrae un BLOB binario de imagen (mediumblob de uniCenta) hacia disco en public/uploads/{folder}/.
     * Usa GD -> WebP (thumb 160px y large 600px) cuando ext-gd esta disponible; si no, guarda el archivo
     * con su extension real verificada por MIME (cero BLOB en MariaDB).
     *
     * @return array{thumb_path: string, large_path: string, formato: string}|null
     */
    public static function extractBlobImageToDisk(
        string $binaryData,
        string $publicRoot,
        string $folder,
        string $legacyId,
    ): ?array {
        if ($binaryData === '' || strlen($binaryData) < 16) {
            return null;
        }

        $finfo = new finfo(FILEINFO_MIME_TYPE);
        $mime = (string) ($finfo->buffer($binaryData) ?: '');
        $ext = match ($mime) {
            'image/webp' => 'webp',
            'image/jpeg' => 'jpg',
            'image/png' => 'png',
            'image/gif' => 'gif',
            default => '',
        };
        if ($ext === '') {
            return null;
        }

        $cleanFolder = trim($folder, '/');
        $targetDir = rtrim($publicRoot, '/') . '/uploads/' . $cleanFolder;
        if (!is_dir($targetDir) && !mkdir($targetDir, 0775, true) && !is_dir($targetDir)) {
            return null;
        }

        $slug = 'leg_' . substr(hash('sha256', $legacyId), 0, 16);

        if (extension_loaded('gd') && function_exists('imagewebp') && function_exists('imagecreatefromstring')) {
            $thumbRel = "/uploads/{$cleanFolder}/{$slug}_thumb.webp";
            $largeRel = "/uploads/{$cleanFolder}/{$slug}_large.webp";
            $src = @imagecreatefromstring($binaryData);
            if ($src !== false) {
                self::saveGdWebp($src, rtrim($publicRoot, '/') . $thumbRel, 160);
                self::saveGdWebp($src, rtrim($publicRoot, '/') . $largeRel, 600);
                imagedestroy($src);
                return ['thumb_path' => $thumbRel, 'large_path' => $largeRel, 'formato' => 'webp_gd'];
            }
        }

        $relPath = "/uploads/{$cleanFolder}/{$slug}.{$ext}";
        $absPath = rtrim($publicRoot, '/') . $relPath;
        if (file_put_contents($absPath, $binaryData) === false) {
            return null;
        }
        return ['thumb_path' => $relPath, 'large_path' => $relPath, 'formato' => $ext . '_directo'];
    }

    private static function saveGdWebp(\GdImage $src, string $destPath, int $maxDim): void
    {
        $ow = imagesx($src);
        $oh = imagesy($src);
        if ($ow <= 0 || $oh <= 0) {
            return;
        }
        $scale = min(1.0, $maxDim / max($ow, $oh));
        $nw = max(1, (int) round($ow * $scale));
        $nh = max(1, (int) round($oh * $scale));
        $dst = imagecreatetruecolor($nw, $nh);
        imagealphablending($dst, false);
        imagesavealpha($dst, true);
        $trans = imagecolorallocatealpha($dst, 0, 0, 0, 127);
        imagefilledrectangle($dst, 0, 0, $nw, $nh, $trans);
        imagecopyresampled($dst, $src, 0, 0, 0, 0, $nw, $nh, $ow, $oh);
        imagewebp($dst, $destPath, 82);
        imagedestroy($dst);
    }

    private static function cleanOptional(mixed $value, int $maxLen): ?string
    {
        if ($value === null) {
            return null;
        }
        $trimmed = trim((string) $value);
        if ($trimmed === '') {
            return null;
        }
        return mb_substr($trimmed, 0, $maxLen, 'UTF-8');
    }
}
