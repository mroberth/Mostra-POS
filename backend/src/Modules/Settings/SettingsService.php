<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Text\PhoneVe;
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
     * Identidad publica del comercio (para Login, tema dinamico y barra de telemetria).
     *
     * @return array<string, mixed>
     */
    public function getPublicBranding(): array
    {
        $map = $this->settingsRepo->getByKeys([
            'comercio.nombre',
            'comercio.rif',
            'comercio.ruta_logo',
            'perfil.rubro',
            'perfil.moneda_protagonista',
            'marca.usar_paleta_personalizada',
            'marca.color_primario',
            'marca.color_acento',
            'marca.color_interactivo',
        ]);

        $useCustom = self::castValue($map['marca.usar_paleta_personalizada'] ?? 'false', 'booleano') === true;
        $primary = $map['marca.color_primario'] ?? BrandThemeValidator::DEFAULT_PRIMARY;
        $accent = $map['marca.color_acento'] ?? BrandThemeValidator::DEFAULT_ACCENT;
        $interactive = $map['marca.color_interactivo'] ?? BrandThemeValidator::DEFAULT_INTERACTIVE;

        try {
            $palette = BrandThemeValidator::evaluatePalette($primary, $accent, $interactive);
        } catch (InvalidArgumentException) {
            $palette = BrandThemeValidator::evaluatePalette(
                BrandThemeValidator::DEFAULT_PRIMARY,
                BrandThemeValidator::DEFAULT_ACCENT,
                BrandThemeValidator::DEFAULT_INTERACTIVE,
            );
            $useCustom = false;
        }

        return [
            'nombre' => $map['comercio.nombre'] ?? 'Mostra',
            'rif' => $map['comercio.rif'] ?? '',
            'ruta_logo' => $map['comercio.ruta_logo'] ?? null,
            'perfil_rubro' => $map['perfil.rubro'] ?? 'general',
            'moneda_protagonista' => ($map['perfil.moneda_protagonista'] ?? 'USD') === 'VES' ? 'VES' : 'USD',
            'marca' => [
                'usar_paleta_personalizada' => $useCustom && $palette['cumple_wcag_aa'],
                'color_primario' => $palette['color_primario'],
                'color_acento' => $palette['color_acento'],
                'color_interactivo' => $palette['color_interactivo'],
                'fg_primario' => $palette['fg_primario'],
                'fg_acento' => $palette['fg_acento'],
            ],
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
            'caja.cierre_ciego',
            'caja.redondeo_efectivo_ves',
            'tasas.alerta_horas_vencimiento',
            'impresion.pie_ticket',
            'impresion.columnas_ticket',
            'impresion.logo_termico_escpos',
            'impresion.bloques_ticket',
            'impresion.qr_url',
            'impresion.qr_etiqueta',
            'impresion.garantias_categoria',
            'perfil.rubro',
            'perfil.moneda_protagonista',
            'perfil.permitir_fraccionados',
            'perfil.manejar_garantia_seriales',
            'perfil.atajos_sugeridos',
            'marca.usar_paleta_personalizada',
            'marca.color_primario',
            'marca.color_acento',
            'marca.color_interactivo',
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

        // Validacion cruzada de contraste WCAG AA si se activa o modifica paleta personalizada (PER-02)
        $touchesBrand = array_key_exists('marca.usar_paleta_personalizada', $validated)
            || array_key_exists('marca.color_primario', $validated)
            || array_key_exists('marca.color_acento', $validated)
            || array_key_exists('marca.color_interactivo', $validated);
        if ($touchesBrand) {
            $useCustom = ($validated['marca.usar_paleta_personalizada'] ?? $beforeValues['marca.usar_paleta_personalizada'] ?? 'false') === 'true';
            $primary = (string) ($validated['marca.color_primario'] ?? $beforeValues['marca.color_primario'] ?? BrandThemeValidator::DEFAULT_PRIMARY);
            $accent = (string) ($validated['marca.color_acento'] ?? $beforeValues['marca.color_acento'] ?? BrandThemeValidator::DEFAULT_ACCENT);
            $interactive = (string) ($validated['marca.color_interactivo'] ?? $beforeValues['marca.color_interactivo'] ?? BrandThemeValidator::DEFAULT_INTERACTIVE);
            $evaluation = BrandThemeValidator::evaluatePalette($primary, $accent, $interactive);
            if ($useCustom && !$evaluation['cumple_wcag_aa']) {
                throw new ValidationException(
                    'La paleta personalizada no cumple con el contraste minimo WCAG AA.',
                    $evaluation['errores'],
                );
            }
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

            if ($key === 'tasas.alerta_horas_vencimiento') {
                if (preg_match('/^\d+$/', $str) !== 1) {
                    throw new InvalidArgumentException('El umbral de alerta debe ser un numero entero de horas entre 1 y 168.');
                }
                $hours = (int) $str;
                if ($hours < 1 || $hours > 168) {
                    throw new InvalidArgumentException('El umbral de alerta debe estar entre 1 y 168 horas.');
                }
                return (string) $hours;
            }

            if ($key === 'caja.redondeo_efectivo_ves') {
                if (preg_match('/^\d+$/', $str) !== 1) {
                    throw new InvalidArgumentException('El redondeo debe ser 0 (desactivado), 1, 5 o 10 Bs.');
                }
                $step = (int) $str;
                if (!in_array($step, [0, 1, 5, 10], true)) {
                    throw new InvalidArgumentException('Valores permitidos para redondeo en efectivo Bs: 0, 1, 5 o 10.');
                }
                return (string) $step;
            }

            if ($key === 'fiscal.retencion_anos') {
                if (preg_match('/^\d+$/', $str) !== 1) {
                    throw new InvalidArgumentException('Los anos de retencion fiscal deben ser un numero entero (minimo 10).');
                }
                $years = (int) $str;
                if ($years < 10 || $years > 30) {
                    throw new InvalidArgumentException('La politica legal de retencion fiscal debe estar entre 10 y 30 anos.');
                }
                return (string) $years;
            }

            Decimal::validateDecimal($str);
            return $str;
        }

        if ($type === 'json') {
            if ($key === 'impresion.bloques_ticket') {
                return json_encode(ReceiptBlocks::normalizeList($rawValue), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            }
            if ($key === 'impresion.garantias_categoria') {
                $warranties = ReceiptBlocks::normalizeCategoryWarranties($rawValue);
                return json_encode($warranties === [] ? new \stdClass() : $warranties, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            }
            if ($key === 'perfil.atajos_sugeridos') {
                $decoded = is_array($rawValue) ? $rawValue : json_decode(trim((string) $rawValue), true);
                if (!is_array($decoded)) {
                    throw new InvalidArgumentException('Los atajos sugeridos deben ser una lista JSON.');
                }
                $clean = array_values(array_unique(array_filter(array_map(
                    static fn($v): string => strtoupper(trim((string) $v)),
                    $decoded,
                ), static fn(string $v): bool => in_array($v, ['F1', 'F2', 'F4', 'F6', 'F8', 'F10'], true))));
                return json_encode($clean, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            }
            if (is_array($rawValue)) {
                return json_encode($rawValue, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            }
            $str = trim((string) $rawValue);
            json_decode($str, true, 512, JSON_THROW_ON_ERROR);
            return $str;
        }

        $text = trim((string) $rawValue);
        if ($key === 'perfil.rubro') {
            $lower = strtolower($text);
            if (!in_array($lower, BusinessProfiles::ALLOWED_CODES, true)) {
                throw new InvalidArgumentException('Rubro comercial no reconocido.');
            }
            return $lower;
        }
        if ($key === 'perfil.moneda_protagonista') {
            $upper = strtoupper($text);
            if (!in_array($upper, ['USD', 'VES'], true)) {
                throw new InvalidArgumentException('La moneda protagonista debe ser USD o VES.');
            }
            return $upper;
        }
        if (in_array($key, ['marca.color_primario', 'marca.color_acento', 'marca.color_interactivo'], true)) {
            return BrandThemeValidator::normalizeHex($text);
        }
        if ($key === 'impresion.qr_url') {
            if ($text === '') {
                return '';
            }
            if (mb_strlen($text) > 255) {
                throw new InvalidArgumentException('La URL del QR no puede exceder 255 caracteres.');
            }
            $validScheme = str_starts_with(strtolower($text), 'https://')
                || str_starts_with(strtolower($text), 'http://')
                || str_starts_with(strtolower($text), 'wa.me/');
            if (!$validScheme || filter_var(str_starts_with(strtolower($text), 'wa.me/') ? 'https://' . $text : $text, FILTER_VALIDATE_URL) === false) {
                throw new InvalidArgumentException('Usa una URL valida (ejemplo: https://wa.me/584121234567).');
            }
            return $text;
        }
        if ($key === 'impresion.qr_etiqueta' && mb_strlen($text) > 80) {
            throw new InvalidArgumentException('La etiqueta del QR no puede exceder 80 caracteres.');
        }
        if ($key === 'fiscal.modalidad_emision') {
            $lower = strtolower($text);
            if (!in_array($lower, ['no_fiscal', 'imprenta_digital', 'maquina_fiscal'], true)) {
                throw new InvalidArgumentException('Modalidad fiscal invalida (usa no_fiscal, imprenta_digital o maquina_fiscal).');
            }
            return $lower;
        }
        if ($key === 'fiscal.imprenta_proveedor') {
            $lower = strtolower($text);
            if (!in_array($lower, ['sandbox_local', 'http_generico'], true)) {
                throw new InvalidArgumentException('Proveedor de Imprenta Digital invalido (usa sandbox_local o http_generico).');
            }
            return $lower;
        }
        if ($key === 'fiscal.imprenta_url' && $text !== '') {
            if (mb_strlen($text) > 255 || !str_starts_with(strtolower($text), 'https://') || filter_var($text, FILTER_VALIDATE_URL) === false) {
                throw new InvalidArgumentException('La URL de la Imprenta Digital debe usar HTTPS valido.');
            }
            return $text;
        }
        if ($key === 'fiscal.imprenta_rif' && $text !== '') {
            return self::normalizeRif($text);
        }
        if ($key === 'fiscal.imprenta_prefijo_control') {
            $clean = strtoupper($text);
            if (preg_match('/^[A-Z0-9]{1,8}$/', $clean) !== 1) {
                throw new InvalidArgumentException('El prefijo de numero de control debe tener entre 1 y 8 caracteres alfanumericos.');
            }
            return $clean;
        }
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
        if ($key === 'comercio.telefono') {
            if ($text === '') {
                return '';
            }
            return PhoneVe::normalizeOptional($text) ?? '';
        }
        if ($key === 'comercio.direccion' && mb_strlen($text) > 255) {
            throw new InvalidArgumentException('La direccion fiscal no puede exceder 255 caracteres.');
        }
        if ($key === 'impresion.pie_ticket' && mb_strlen($text) > 500) {
            throw new InvalidArgumentException('El mensaje final del ticket no puede exceder 500 caracteres.');
        }

        return $text;
    }

    /**
     * Consulta el manifiesto del ultimo respaldo local (sin exponer rutas sensibles del SO).
     *
     * @return array<string, mixed>
     */
    public function getBackupStatus(): array
    {
        $backendRoot = dirname(__DIR__, 3);
        $manifestPath = $backendRoot . '/storage/backups/last_backup.json';

        if (!is_file($manifestPath)) {
            return [
                'estado' => 'sin_respaldo',
                'ultimo_exitoso_en' => null,
                'horas_desde_ultimo' => null,
                'tamano_bytes' => null,
                'bd_incluida' => false,
                'archivos_uploads' => 0,
                'copia_secundaria_ok' => false,
                'copia_secundaria_detalle' => null,
            ];
        }

        $raw = file_get_contents($manifestPath);
        $decoded = is_string($raw) ? json_decode($raw, true) : null;
        if (!is_array($decoded) || empty($decoded['ultimo_exitoso_en'])) {
            return [
                'estado' => 'sin_respaldo',
                'ultimo_exitoso_en' => null,
                'horas_desde_ultimo' => null,
                'tamano_bytes' => null,
                'bd_incluida' => false,
                'archivos_uploads' => 0,
                'copia_secundaria_ok' => false,
                'copia_secundaria_detalle' => null,
            ];
        }

        $hours = 0;
        try {
            $last = new \DateTimeImmutable((string) $decoded['ultimo_exitoso_en']);
            $diff = max(0, (new \DateTimeImmutable('now'))->getTimestamp() - $last->getTimestamp());
            $hours = intdiv($diff, 3600);
        } catch (Throwable) {
            $hours = 0;
        }

        return [
            'estado' => $hours >= 24 ? 'pendiente' : 'al_dia',
            'ultimo_exitoso_en' => (string) $decoded['ultimo_exitoso_en'],
            'horas_desde_ultimo' => $hours,
            'tamano_bytes' => (int) ($decoded['tamano_bytes'] ?? 0),
            'bd_incluida' => (bool) ($decoded['bd_incluida'] ?? false),
            'archivos_uploads' => (int) ($decoded['archivos_uploads'] ?? 0),
            'copia_secundaria_ok' => (bool) ($decoded['copia_secundaria_ok'] ?? false),
            'copia_secundaria_detalle' => $decoded['copia_secundaria_detalle'] ?? null,
        ];
    }

    /**
     * Ejecuta el script CLI de respaldo local de BD + uploads y registra auditoria.
     *
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function runBackupNow(array $actor, string $ip): array
    {
        $backendRoot = dirname(__DIR__, 3);
        $script = $backendRoot . '/bin/backup.php';
        if (!is_file($script)) {
            throw new DomainException('No se encontro el script de respaldo local.', 500, 'BACKUP_SCRIPT_MISSING');
        }

        require_once $script;
        if (!function_exists('runMostraBackup')) {
            throw new DomainException('El script de respaldo no expone runMostraBackup.', 500, 'BACKUP_INVALID_SCRIPT');
        }

        $secondary = \PosCore\Core\Config\Env::get('BACKUP_SECONDARY_DIR', '') ?? '';
        try {
            /** @var array<string, mixed> $manifest */
            $manifest = runMostraBackup($backendRoot, $secondary);
        } catch (Throwable $e) {
            throw new DomainException('No se pudo generar el respaldo: ' . $e->getMessage(), 500, 'BACKUP_FAILED');
        }

        $this->auditLogger->record(
            userId: (int) ($actor['id'] ?? 0),
            action: 'sistema.respaldo',
            entityType: 'configuraciones',
            entityId: 'respaldo',
            before: null,
            after: [
                'ultimo_exitoso_en' => $manifest['ultimo_exitoso_en'] ?? null,
                'bd_incluida' => $manifest['bd_incluida'] ?? false,
                'tamano_bytes' => $manifest['tamano_bytes'] ?? 0,
            ],
            ipAddress: $ip,
        );

        return $this->getBackupStatus();
    }

    /**
     * Lista los presets disponibles por rubro comercial (PER-01).
     *
     * @return list<array<string, mixed>>
     */
    public function listBusinessProfiles(): array
    {
        return BusinessProfiles::all();
    }

    /**
     * Aplica un preset de rubro a las configuraciones del comercio en una transaccion atomica (PER-01).
     *
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function applyBusinessProfile(string $profileCode, array $actor, string $ip): array
    {
        $profile = BusinessProfiles::find($profileCode);
        if ($profile === null) {
            throw new ValidationException('Perfil de rubro no encontrado.', [
                'codigo' => 'Selecciona un perfil valido (bodegon, ferreteria, repuestos, licoreria o distribuidora).',
            ]);
        }

        /** @var array<string, mixed> $presetValues */
        $presetValues = $profile['configuraciones'];
        $existingRows = $this->settingsRepo->getAllSettings();
        $schemaByKey = [];
        $beforeValues = [];
        foreach ($existingRows as $row) {
            $k = (string) $row['clave'];
            $schemaByKey[$k] = (string) $row['tipo_valor'];
            $beforeValues[$k] = $row['valor'];
        }

        $toUpdate = [];
        foreach ($presetValues as $key => $val) {
            if (!array_key_exists($key, $schemaByKey)) {
                continue;
            }
            $toUpdate[$key] = self::normalizeAndValidateSetting($key, $val, $schemaByKey[$key]);
        }

        $this->pdo->beginTransaction();
        try {
            $this->settingsRepo->lockAllSettingsForUpdate();
            $this->settingsRepo->updateExistingKeys($toUpdate, (int) ($actor['id'] ?? 0));
            $this->auditLogger->record(
                userId: (int) ($actor['id'] ?? 0),
                action: 'configuracion.aplicar_perfil',
                entityType: 'configuraciones',
                entityId: (string) $profile['codigo'],
                before: array_intersect_key($beforeValues, $toUpdate),
                after: $toUpdate,
                ipAddress: $ip,
            );
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return [
            'perfil_aplicado' => $profile['codigo'],
            'configuracion' => $this->getAll(true),
        ];
    }

    /**
     * Obtiene las preferencias propias del usuario autenticado para una terminal (PER-04).
     *
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function getUserPreferences(array $actor, string $terminalCode): array
    {
        $prefsRepo = new UserPreferencesRepository($this->pdo);
        $code = trim($terminalCode) !== '' ? trim($terminalCode) : 'CAJA-01';
        $terminal = $prefsRepo->findTerminalByCode($code);
        if ($terminal === null) {
            throw new NotFoundException(sprintf('Terminal "%s" no encontrada.', $code));
        }

        $userId = (int) ($actor['id'] ?? 0);
        $terminalId = (int) $terminal['id'];
        $existing = $prefsRepo->findByUserAndTerminal($userId, $terminalId);
        if ($existing !== null) {
            return $existing;
        }

        $globalDefaults = $this->settingsRepo->getByKeys(['perfil.moneda_protagonista']);
        $defaultCurrency = ($globalDefaults['perfil.moneda_protagonista'] ?? 'USD') === 'VES' ? 'VES' : 'USD';

        return [
            'usuario_id' => $userId,
            'terminal_id' => $terminalId,
            'productos_favoritos' => [],
            'mostrar_fotos' => true,
            'densidad_catalogo' => 'tactil',
            'orden_metodos_pago' => UserPreferencesRepository::DEFAULT_PAYMENT_ORDER,
            'moneda_protagonista' => $defaultCurrency,
            'actualizado_en' => null,
        ];
    }

    /**
     * Actualiza las preferencias propias del usuario autenticado para una terminal (PER-04).
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function updateUserPreferences(array $payload, array $actor): array
    {
        $prefsRepo = new UserPreferencesRepository($this->pdo);
        $code = trim((string) ($payload['terminal_codigo'] ?? 'CAJA-01'));
        if ($code === '') {
            $code = 'CAJA-01';
        }
        $terminal = $prefsRepo->findTerminalByCode($code);
        if ($terminal === null) {
            throw new NotFoundException(sprintf('Terminal "%s" no encontrada.', $code));
        }

        $userId = (int) ($actor['id'] ?? 0);
        $terminalId = (int) $terminal['id'];
        $current = $this->getUserPreferences($actor, $code);

        $favorites = $current['productos_favoritos'];
        if (array_key_exists('productos_favoritos', $payload)) {
            if (!is_array($payload['productos_favoritos'])) {
                throw new ValidationException('La lista de productos favoritos no es valida.');
            }
            $favorites = array_values(array_unique(array_filter(
                array_map(static fn($id): int => (int) $id, $payload['productos_favoritos']),
                static fn(int $id): bool => $id > 0,
            )));
            if (count($favorites) > 24) {
                throw new ValidationException('Puedes fijar hasta 24 productos favoritos por terminal.');
            }
        }

        $showPhotos = array_key_exists('mostrar_fotos', $payload)
            ? self::parseStrictBool($payload['mostrar_fotos'])
            : (bool) $current['mostrar_fotos'];

        $density = array_key_exists('densidad_catalogo', $payload)
            ? strtolower(trim((string) $payload['densidad_catalogo']))
            : (string) $current['densidad_catalogo'];
        if (!in_array($density, ['tactil', 'compacta'], true)) {
            throw new ValidationException('Densidad invalida. Usa "tactil" o "compacta".');
        }

        $paymentOrder = $current['orden_metodos_pago'];
        if (array_key_exists('orden_metodos_pago', $payload)) {
            $paymentOrder = self::normalizePaymentMethodOrder($payload['orden_metodos_pago']);
        }

        $primaryCurrency = array_key_exists('moneda_protagonista', $payload)
            ? strtoupper(trim((string) $payload['moneda_protagonista']))
            : (string) $current['moneda_protagonista'];
        if (!in_array($primaryCurrency, ['USD', 'VES'], true)) {
            throw new ValidationException('La moneda protagonista debe ser USD o VES.');
        }

        return $prefsRepo->upsert(
            userId: $userId,
            terminalId: $terminalId,
            favoriteProductIds: $favorites,
            showPhotos: $showPhotos,
            density: $density,
            paymentOrder: $paymentOrder,
            primaryCurrency: $primaryCurrency,
        );
    }

    /**
     * @return list<string>
     */
    public static function normalizePaymentMethodOrder(mixed $raw): array
    {
        if (!is_array($raw)) {
            throw new ValidationException('El orden de metodos de pago debe ser una lista.');
        }

        $allowed = UserPreferencesRepository::DEFAULT_PAYMENT_ORDER;
        $seen = [];
        $result = [];
        foreach ($raw as $method) {
            $code = strtolower(trim((string) $method));
            if (!in_array($code, $allowed, true) || isset($seen[$code])) {
                continue;
            }
            $seen[$code] = true;
            $result[] = $code;
        }
        foreach ($allowed as $fallback) {
            if (!isset($seen[$fallback])) {
                $result[] = $fallback;
            }
        }
        return $result;
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listTerminals(bool $onlyActive = false): array
    {
        return $this->settingsRepo->listTerminals($onlyActive);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createTerminal(array $payload, array $actor, string $ip): array
    {
        $code = strtoupper(trim((string) ($payload['codigo'] ?? '')));
        $name = trim((string) ($payload['nombre'] ?? ''));
        $printerMode = strtolower(trim((string) ($payload['modo_impresora'] ?? 'agente_escpos')));
        $agentUrlRaw = trim((string) ($payload['url_agente_impresora'] ?? ''));
        $agentUrl = $agentUrlRaw !== '' ? rtrim($agentUrlRaw, '/') : null;
        $warehouseRaw = $payload['almacen_por_defecto_id'] ?? null;
        $warehouseId = $warehouseRaw !== null && $warehouseRaw !== '' ? (int) $warehouseRaw : null;

        $errors = [];
        $active = true;
        try {
            $active = array_key_exists('activo', $payload) ? self::parseStrictBool($payload['activo']) : true;
        } catch (InvalidArgumentException $e) {
            $errors['activo'] = $e->getMessage();
        }

        if ($code === '' || preg_match('/^[A-Z0-9_-]{2,30}$/', $code) !== 1) {
            $errors['codigo'] = 'Codigo invalido (2-30 caracteres: mayusculas, numeros, guion o guion bajo, ej. CAJA-02).';
        }
        if ($name === '' || mb_strlen($name) > 80) {
            $errors['nombre'] = 'El nombre de la caja es obligatorio (maximo 80 caracteres).';
        }
        if (!in_array($printerMode, ['ninguno', 'agente_escpos', 'agente_fiscal'], true)) {
            $errors['modo_impresora'] = 'Modo de impresora invalido. Usa ninguno, agente_escpos o agente_fiscal.';
        }
        if ($agentUrl !== null) {
            if (mb_strlen($agentUrl) > 255 || !filter_var($agentUrl, FILTER_VALIDATE_URL)) {
                $errors['url_agente_impresora'] = 'Ingresa una URL valida (ej. http://127.0.0.1:9100).';
            } else {
                $scheme = strtolower((string) parse_url($agentUrl, PHP_URL_SCHEME));
                if (!in_array($scheme, ['http', 'https'], true)) {
                    $errors['url_agente_impresora'] = 'La URL del agente debe usar http:// o https://.';
                }
            }
        }
        if ($warehouseId !== null && ($warehouseId <= 0 || !$this->settingsRepo->warehouseExists($warehouseId))) {
            $errors['almacen_por_defecto_id'] = 'El deposito/almacen seleccionado no existe o esta inactivo.';
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos de la caja/terminal.', $errors);
        }

        if ($this->settingsRepo->existsTerminalCode($code)) {
            throw new DomainException('Ya existe una caja/terminal con ese codigo.', 409, 'DUPLICATE_TERMINAL_CODE');
        }

        $this->pdo->beginTransaction();
        try {
            $id = $this->settingsRepo->createTerminal(
                code: $code,
                name: $name,
                defaultWarehouseId: $warehouseId,
                printerMode: $printerMode,
                printerAgentUrl: $agentUrl,
                active: $active,
            );
            $created = $this->settingsRepo->findTerminalById($id);

            $this->auditLogger->record(
                userId: (int) ($actor['id'] ?? 0),
                action: 'terminal.crear',
                entityType: 'terminales',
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
    public function updateTerminal(int $id, array $payload, array $actor, string $ip): array
    {
        if ($id <= 0) {
            throw new NotFoundException('Caja/terminal no encontrada.');
        }

        $this->pdo->beginTransaction();
        try {
            $existing = $this->settingsRepo->findTerminalById($id, forUpdate: true);
            if ($existing === null) {
                throw new NotFoundException('Caja/terminal no encontrada.');
            }

            $name = array_key_exists('nombre', $payload)
                ? trim((string) $payload['nombre'])
                : (string) $existing['nombre'];
            $printerMode = array_key_exists('modo_impresora', $payload)
                ? strtolower(trim((string) $payload['modo_impresora']))
                : (string) $existing['modo_impresora'];
            $agentUrl = $existing['url_agente_impresora'];
            if (array_key_exists('url_agente_impresora', $payload)) {
                $rawUrl = trim((string) ($payload['url_agente_impresora'] ?? ''));
                $agentUrl = $rawUrl !== '' ? rtrim($rawUrl, '/') : null;
            }
            $warehouseId = $existing['almacen_por_defecto_id'];
            if (array_key_exists('almacen_por_defecto_id', $payload)) {
                $rawWh = $payload['almacen_por_defecto_id'];
                $warehouseId = $rawWh !== null && $rawWh !== '' ? (int) $rawWh : null;
            }

            $errors = [];
            $active = (bool) $existing['activo'];
            if (array_key_exists('activo', $payload)) {
                try {
                    $active = self::parseStrictBool($payload['activo']);
                } catch (InvalidArgumentException $e) {
                    $errors['activo'] = $e->getMessage();
                }
            }

            if ($name === '' || mb_strlen($name) > 80) {
                $errors['nombre'] = 'El nombre de la caja es obligatorio (maximo 80 caracteres).';
            }
            if (!in_array($printerMode, ['ninguno', 'agente_escpos', 'agente_fiscal'], true)) {
                $errors['modo_impresora'] = 'Modo de impresora invalido. Usa ninguno, agente_escpos o agente_fiscal.';
            }
            if ($agentUrl !== null) {
                if (mb_strlen($agentUrl) > 255 || !filter_var($agentUrl, FILTER_VALIDATE_URL)) {
                    $errors['url_agente_impresora'] = 'Ingresa una URL valida (ej. http://127.0.0.1:9100).';
                } else {
                    $scheme = strtolower((string) parse_url($agentUrl, PHP_URL_SCHEME));
                    if (!in_array($scheme, ['http', 'https'], true)) {
                        $errors['url_agente_impresora'] = 'La URL del agente debe usar http:// o https://.';
                    }
                }
            }
            if ($warehouseId !== null && ($warehouseId <= 0 || !$this->settingsRepo->warehouseExists($warehouseId))) {
                $errors['almacen_por_defecto_id'] = 'El deposito/almacen seleccionado no existe o esta inactivo.';
            }
            if (!$active && (bool) $existing['activo'] && $this->settingsRepo->countActiveTerminals($id) === 0) {
                $errors['activo'] = 'Debe existir al menos una caja/terminal activa en el sistema.';
            }

            if ($errors !== []) {
                throw new ValidationException('Revisa los datos de la caja/terminal.', $errors);
            }

            $this->settingsRepo->updateTerminal(
                id: $id,
                name: $name,
                defaultWarehouseId: $warehouseId,
                printerMode: $printerMode,
                printerAgentUrl: $agentUrl,
                active: $active,
            );
            $updated = $this->settingsRepo->findTerminalById($id);

            $this->auditLogger->record(
                userId: (int) ($actor['id'] ?? 0),
                action: 'terminal.actualizar',
                entityType: 'terminales',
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
}
