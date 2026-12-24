<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Media\WebpImageProcessor;
use PosCore\Core\Money\Decimal;
use Throwable;

final class SettingsService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly SettingsRepository $settingsRepo,
        private readonly AuditLogger $auditLogger,
        private readonly WebpImageProcessor $imageProcessor,
    ) {}

    /**
     * Identidad publica del comercio (para Login y barra de telemetria).
     *
     * @return array{nombre: string, rif: string, ruta_logo: string|null}
     */
    public function getPublicBranding(): array
    {
        $map = $this->settingsRepo->getByKeys([
            'comercio.nombre',
            'comercio.rif',
            'comercio.ruta_logo',
        ]);

        return [
            'nombre' => $map['comercio.nombre'] ?? 'Mostra',
            'rif' => $map['comercio.rif'] ?? '',
            'ruta_logo' => $map['comercio.ruta_logo'] ?? null,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getAll(bool $includeAdminMeta = true): array
    {
        $rows = $this->settingsRepo->getAllSettings();
        $typed = [];

        $publicKeys = [
            'comercio.nombre',
            'comercio.rif',
            'comercio.direccion',
            'comercio.telefono',
            'comercio.ruta_logo',
            'fiscal.igtf_habilitado',
            'fiscal.tasa_igtf',
            'impresion.pie_ticket',
            'impresion.columnas_ticket',
        ];

        foreach ($rows as $row) {
            $key = (string) $row['clave'];
            if (!$includeAdminMeta && !in_array($key, $publicKeys, true)) {
                continue;
            }
            $typed[$key] = self::castValue(
                $row['valor'] !== null ? (string) $row['valor'] : null,
                (string) $row['tipo_valor'],
            );
        }

        if (!$includeAdminMeta) {
            return [
                'valores' => $typed,
                'items' => [],
                'impuestos' => $this->settingsRepo->listTaxes(),
                'terminales' => [],
                'almacenes' => [],
            ];
        }

        return [
            'valores' => $typed,
            'items' => $rows,
            'impuestos' => $this->settingsRepo->listTaxes(),
            'terminales' => $this->settingsRepo->listTerminals(),
            'almacenes' => $this->settingsRepo->listWarehouses(),
        ];
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function updateSettings(array $payload, array $actor, string $ip): array
    {
        $updates = isset($payload['valores']) && is_array($payload['valores'])
            ? $payload['valores']
            : $payload;

        if ($updates === []) {
            throw new ValidationException('No se recibieron parametros de configuracion para actualizar.');
        }

        $existingRows = $this->settingsRepo->getAllSettings();
        $schemaByKey = [];
        $beforeValues = [];
        foreach ($existingRows as $row) {
            $key = (string) $row['clave'];
            $schemaByKey[$key] = (string) $row['tipo_valor'];
            $beforeValues[$key] = $row['valor'];
        }

        $validated = [];
        $errors = [];

        foreach ($updates as $key => $rawValue) {
            if (!is_string($key) || !array_key_exists($key, $schemaByKey)) {
                $errors[(string) $key] = 'Clave de configuracion desconocida.';
                continue;
            }

            $type = $schemaByKey[$key];
            try {
                $validated[$key] = self::normalizeAndValidateSetting($key, $rawValue, $type);
            } catch (InvalidArgumentException $e) {
                $errors[$key] = $e->getMessage();
            }
        }

        if ($errors !== []) {
            throw new ValidationException('Algunos parametros de configuracion no son validos.', $errors);
        }

        $removedLogoPath = null;
        $this->pdo->beginTransaction();
        try {
            $this->settingsRepo->lockAllSettingsForUpdate();
            $freshRows = $this->settingsRepo->getAllSettings();
            $freshBefore = [];
            foreach ($freshRows as $row) {
                $freshBefore[(string) $row['clave']] = $row['valor'];
            }

            if (array_key_exists('comercio.ruta_logo', $validated) && $validated['comercio.ruta_logo'] === null) {
                $prevLogo = $freshBefore['comercio.ruta_logo'] ?? null;
                if (is_string($prevLogo) && $prevLogo !== '') {
                    $removedLogoPath = $prevLogo;
                }
            }

            $this->settingsRepo->updateExistingKeys($validated, (int) $actor['id']);
            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'configuracion.actualizar',
                entityType: 'configuraciones',
                entityId: 'global',
                before: array_intersect_key($freshBefore, $validated),
                after: $validated,
                ipAddress: $ip,
            );
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        if ($removedLogoPath !== null) {
            $this->imageProcessor->deleteRelativePath($removedLogoPath);
        }

        return $this->getAll(true);
    }

    /**
     * @param array<string, mixed> $files
     * @param array<string, mixed> $actor
     * @return array{ruta_logo: string}
     */
    public function uploadLogo(array $files, array $actor, string $ip): array
    {
        $file = isset($files['logo']) && is_array($files['logo'])
            ? $files['logo']
            : (isset($files['image']) && is_array($files['image']) ? $files['image'] : null);

        $current = $this->settingsRepo->getByKeys(['comercio.ruta_logo']);
        $previousLogo = $current['comercio.ruta_logo'] ?? null;

        $newLogoPath = $this->imageProcessor->storeSingleWebp('comercio', $file, 320);

        $this->pdo->beginTransaction();
        try {
            $this->settingsRepo->updateExistingKeys(['comercio.ruta_logo' => $newLogoPath], (int) $actor['id']);
            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'configuracion.logo',
                entityType: 'configuraciones',
                entityId: 'comercio.ruta_logo',
                before: ['ruta_logo' => $previousLogo],
                after: ['ruta_logo' => $newLogoPath],
                ipAddress: $ip,
            );
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            $this->imageProcessor->deleteRelativePath($newLogoPath);
            throw $e;
        }

        if ($previousLogo !== null && $previousLogo !== $newLogoPath) {
            $this->imageProcessor->deleteRelativePath($previousLogo);
        }

        return ['ruta_logo' => $newLogoPath];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listTaxes(bool $onlyActive = false): array
    {
        return $this->settingsRepo->listTaxes($onlyActive);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createTax(array $payload, array $actor, string $ip): array
    {
        $code = strtoupper(trim((string) ($payload['codigo'] ?? '')));
        $name = trim((string) ($payload['nombre'] ?? ''));
        $rateRaw = trim((string) ($payload['tasa'] ?? ''));
        $fiscalCode = isset($payload['codigo_fiscal']) && trim((string) $payload['codigo_fiscal']) !== ''
            ? trim((string) $payload['codigo_fiscal'])
            : null;

        $errors = [];
        $isDefault = false;
        $active = true;
        try {
            $isDefault = array_key_exists('por_defecto', $payload) ? self::parseStrictBool($payload['por_defecto']) : false;
        } catch (InvalidArgumentException $e) {
            $errors['por_defecto'] = $e->getMessage();
        }
        try {
            $active = array_key_exists('activo', $payload) ? self::parseStrictBool($payload['activo']) : true;
        } catch (InvalidArgumentException $e) {
            $errors['activo'] = $e->getMessage();
        }

        if ($code === '' || preg_match('/^[A-Z0-9_-]{2,30}$/', $code) !== 1) {
            $errors['codigo'] = 'Codigo invalido (2-30 caracteres en mayusculas, numeros o guion bajo).';
        }
        if ($name === '' || mb_strlen($name) > 80) {
            $errors['nombre'] = 'El nombre del impuesto es obligatorio (maximo 80 caracteres).';
        }
        if ($fiscalCode !== null && mb_strlen($fiscalCode) > 10) {
            $errors['codigo_fiscal'] = 'El codigo fiscal no puede exceder 10 caracteres.';
        }
        if ($isDefault && !$active) {
            $errors['por_defecto'] = 'No puedes marcar como predeterminado un impuesto inactivo.';
        }

        $rateFormatted = '0.0000';
        try {
            $normalizedRate = self::parseStrictFlexibleDecimal($rateRaw, 4);
            $rateFormatted = Decimal::roundHalfUp($normalizedRate, 4);
            if (Decimal::isNegative($rateFormatted, 4) || Decimal::greaterThan($rateFormatted, '100.0000', 4)) {
                $errors['tasa'] = 'La tasa de impuesto debe estar entre 0,0000 y 100,0000.';
            }
        } catch (InvalidArgumentException $e) {
            $errors['tasa'] = $e->getMessage();
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del impuesto.', $errors);
        }

        if ($this->settingsRepo->existsTaxCode($code)) {
            throw new DomainException('Ya existe un impuesto con ese codigo.', 409, 'DUPLICATE_TAX_CODE');
        }

        $this->pdo->beginTransaction();
        try {
            if ($isDefault) {
                $this->settingsRepo->clearDefaultTax();
            }
            $id = $this->settingsRepo->createTax($code, $name, $rateFormatted, $fiscalCode, $isDefault, $active);
            $created = $this->settingsRepo->findTaxById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'impuesto.crear',
                entityType: 'impuestos',
                entityId: $id,
                before: null,
                after: $created,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return $created ?? [];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function updateTax(int $id, array $payload, array $actor, string $ip): array
    {
        $this->pdo->beginTransaction();
        try {
            $existing = $this->settingsRepo->findTaxByIdForUpdate($id);
            if ($existing === null) {
                throw new NotFoundException('Impuesto no encontrado.');
            }

            $name = trim((string) ($payload['nombre'] ?? $existing['nombre']));
            $rateRaw = array_key_exists('tasa', $payload) ? trim((string) $payload['tasa']) : (string) $existing['tasa'];
            $fiscalCode = array_key_exists('codigo_fiscal', $payload)
                ? (trim((string) ($payload['codigo_fiscal'] ?? '')) !== '' ? trim((string) $payload['codigo_fiscal']) : null)
                : $existing['codigo_fiscal'];

            $errors = [];
            $isDefault = (bool) $existing['por_defecto'];
            $active = (bool) $existing['activo'];
            try {
                if (array_key_exists('por_defecto', $payload)) {
                    $isDefault = self::parseStrictBool($payload['por_defecto']);
                }
            } catch (InvalidArgumentException $e) {
                $errors['por_defecto'] = $e->getMessage();
            }
            try {
                if (array_key_exists('activo', $payload)) {
                    $active = self::parseStrictBool($payload['activo']);
                }
            } catch (InvalidArgumentException $e) {
                $errors['activo'] = $e->getMessage();
            }

            if ($name === '' || mb_strlen($name) > 80) {
                $errors['nombre'] = 'El nombre del impuesto es obligatorio (maximo 80 caracteres).';
            }
            if ($fiscalCode !== null && mb_strlen($fiscalCode) > 10) {
                $errors['codigo_fiscal'] = 'El codigo fiscal no puede exceder 10 caracteres.';
            }
            if ($isDefault && !$active) {
                $errors['activo'] = 'No puedes desactivar el impuesto predeterminado.';
            }

            $rateFormatted = (string) $existing['tasa'];
            try {
                $normalizedRate = self::parseStrictFlexibleDecimal($rateRaw, 4);
                $rateFormatted = Decimal::roundHalfUp($normalizedRate, 4);
                if (Decimal::isNegative($rateFormatted, 4) || Decimal::greaterThan($rateFormatted, '100.0000', 4)) {
                    $errors['tasa'] = 'La tasa debe estar entre 0,0000 y 100,0000.';
                }
            } catch (InvalidArgumentException $e) {
                $errors['tasa'] = $e->getMessage();
            }

            if ($errors !== []) {
                throw new ValidationException('Revisa los datos del impuesto.', $errors);
            }

            if (!$isDefault && (bool) $existing['por_defecto']) {
                $others = $this->settingsRepo->countActiveDefaultTaxes($id);
                if ($others === 0) {
                    throw new DomainException(
                        'Debe existir al menos un impuesto activo y predeterminado. Marca otro impuesto como predeterminado primero.',
                        422,
                        'DEFAULT_TAX_REQUIRED',
                    );
                }
            }

            if ($isDefault) {
                $this->settingsRepo->clearDefaultTax();
            }
            $this->settingsRepo->updateTax($id, $name, $rateFormatted, $fiscalCode, $isDefault, $active);
            $updated = $this->settingsRepo->findTaxById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'impuesto.actualizar',
                entityType: 'impuestos',
                entityId: $id,
                before: $existing,
                after: $updated,
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return $updated ?? [];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    public static function castValue(?string $value, string $type): mixed
    {
        if ($value === null) {
            return null;
        }

        return match ($type) {
            'booleano' => in_array(strtolower(trim($value)), ['1', 'true', 'si', 'yes'], true),
            'json' => json_decode($value, true),
            default => $value,
        };
    }

    public static function parseStrictBool(mixed $value): bool
    {
        if (is_bool($value)) {
            return $value;
        }
        if ($value === 1 || $value === '1') {
            return true;
        }
        if ($value === 0 || $value === '0') {
            return false;
        }
        if (is_string($value)) {
            $lower = strtolower(trim($value));
            if ($lower === 'true') {
                return true;
            }
            if ($lower === 'false') {
                return false;
            }
        }
        throw new InvalidArgumentException('Debe ser un valor booleano (true o false).');
    }

    /**
     * Acepta formato venezolano (1.200,50 / 3,00) y punto decimal simple (3.00 / 16.0000).
     * Rechaza strings ambiguos, multiples puntos sin coma y exceso de decimales (sin redondeo silencioso).
     */
    public static function parseStrictFlexibleDecimal(string $raw, int $maxScale): string
    {
        $clean = trim($raw);
        if ($clean === '') {
            throw new InvalidArgumentException('Ingresa un valor numerico valido.');
        }

        if (str_contains($clean, ',')) {
            // Formato venezolano: puntos opcionales de miles y coma decimal
            if (preg_match('/^\d{1,3}(\.\d{3})*(,\d+)?$|^\d+(,\d+)?$/', $clean) !== 1) {
                throw new InvalidArgumentException('Formato numerico invalido (ejemplo: 1.200,50 o 3,00).');
            }
            $clean = str_replace('.', '', $clean);
            $clean = str_replace(',', '.', $clean);
        } elseif (substr_count($clean, '.') > 1) {
            throw new InvalidArgumentException('Formato numerico invalido. Usa coma para decimales (ej. 1.200,50).');
        }

        Decimal::validateDecimal($clean);
        Decimal::assertMaxScale($clean, $maxScale);
        return $clean;
    }

    public static function normalizeRif(string $raw): string
    {
        $upper = strtoupper(trim($raw));
        if ($upper === '') {
            return '';
        }
        if (preg_match('/^([VEJGP])-(\d{6,10})-(\d)$/', $upper, $matches) === 1) {
            return $matches[1] . '-' . $matches[2] . '-' . $matches[3];
        }
        if (preg_match('/^([VEJGP])-?(\d{8})(\d)$/', $upper, $matches) === 1) {
            return $matches[1] . '-' . $matches[2] . '-' . $matches[3];
        }
        if (preg_match('/^([VEJGP])-?(\d{6,10})$/', $upper, $matches) === 1) {
            return $matches[1] . '-' . $matches[2];
        }
        throw new InvalidArgumentException('Formato de RIF invalido (ejemplo: J-12345678-9).');
    }

    public static function normalizeAndValidateSetting(string $key, mixed $rawValue, string $type): ?string
    {
        if ($rawValue === null) {
            if ($key === 'comercio.ruta_logo') {
                return null;
            }
            throw new InvalidArgumentException('Este parametro no puede quedar vacio.');
        }

        if ($type === 'booleano') {
            return self::parseStrictBool($rawValue) ? 'true' : 'false';
        }

        if ($type === 'numero') {
            $str = trim((string) $rawValue);

            if ($key === 'fiscal.tasa_igtf') {
                $normalized = self::parseStrictFlexibleDecimal($str, 2);
                $rounded = Decimal::roundHalfUp($normalized, 2);
                if (Decimal::isNegative($rounded, 2) || Decimal::greaterThan($rounded, '100.00', 2)) {
                    throw new InvalidArgumentException('La tasa IGTF debe estar entre 0,00 y 100,00.');
                }
                return $rounded;
            }

            if ($key === 'impresion.columnas_ticket') {
                if (preg_match('/^\d+$/', $str) !== 1) {
                    throw new InvalidArgumentException('Las columnas del ticket deben ser un numero entero entre 32 y 80.');
                }
                $cols = (int) $str;
                if ($cols < 32 || $cols > 80) {
                    throw new InvalidArgumentException('Las columnas del ticket deben estar entre 32 y 80.');
                }
                return (string) $cols;
            }

            Decimal::validateDecimal($str);
            return $str;
        }

        if ($type === 'json') {
            if (is_array($rawValue)) {
                return json_encode($rawValue, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            }
            $str = trim((string) $rawValue);
            json_decode($str, true, 512, JSON_THROW_ON_ERROR);
            return $str;
        }

        $text = trim((string) $rawValue);
        if ($key === 'comercio.nombre') {
            if ($text === '') {
                throw new InvalidArgumentException('El nombre comercial es obligatorio.');
            }
            if (mb_strlen($text) > 120) {
                throw new InvalidArgumentException('El nombre comercial no puede exceder 120 caracteres.');
            }
        }
        if ($key === 'comercio.rif') {
            if ($text === '') {
                return '';
            }
            $normalizedRif = self::normalizeRif($text);
            if (mb_strlen($normalizedRif) > 20) {
                throw new InvalidArgumentException('El RIF no puede exceder 20 caracteres.');
            }
            return $normalizedRif;
        }
        if ($key === 'comercio.telefono' && mb_strlen($text) > 40) {
            throw new InvalidArgumentException('El telefono no puede exceder 40 caracteres.');
        }
        if ($key === 'comercio.direccion' && mb_strlen($text) > 255) {
            throw new InvalidArgumentException('La direccion fiscal no puede exceder 255 caracteres.');
        }
        if ($key === 'impresion.pie_ticket' && mb_strlen($text) > 500) {
            throw new InvalidArgumentException('El mensaje final del ticket no puede exceder 500 caracteres.');
        }

        return $text;
    }
}
