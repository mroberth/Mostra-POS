<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use PosCore\Modules\Sales\SaleRepository;
use PosCore\Modules\Settings\SettingsRepository;
use Throwable;

/**
 * Orquestador de cumplimiento fiscal SENIAT — Bloque A (FIS-01, FIS-02, FIS-03, FIS-06).
 * Separacion estricta entre correlativos comerciales (numero_venta) y correlativos fiscales sin saltos.
 */
final class FiscalService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly FiscalRepository $fiscalRepo,
        private readonly SaleRepository $saleRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly SettingsRepository $settingsRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @return list<array<string, mixed>>
     */
    public function listSeries(bool $onlyActive = false): array
    {
        return $this->fiscalRepo->listSeries($onlyActive);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createSeries(array $payload, array $actor, string $ip): array
    {
        $docType = strtolower(trim((string) ($payload['tipo_documento'] ?? '')));
        $seriesCode = strtoupper(trim((string) ($payload['codigo_serie'] ?? '')));
        $prefix = strtoupper(trim((string) ($payload['prefijo'] ?? '')));
        $pad = (int) ($payload['longitud_relleno'] ?? 8);
        $isContingency = (bool) ($payload['es_contingencia'] ?? false);
        $rangeFrom = trim((string) ($payload['rango_control_desde'] ?? '')) ?: null;
        $rangeTo = trim((string) ($payload['rango_control_hasta'] ?? '')) ?: null;

        if (!in_array($docType, FiscalDocumentBuilder::ALLOWED_DOC_TYPES, true)) {
            throw new ValidationException('Tipo de documento fiscal invalido.');
        }
        if ($seriesCode === '' || preg_match('/^[A-Z0-9_-]{1,20}$/', $seriesCode) !== 1) {
            throw new ValidationException('Codigo de serie invalido (usa letras/numeros/guion, max. 20).');
        }
        if ($prefix === '' || mb_strlen($prefix) > 20) {
            throw new ValidationException('Prefijo obligatorio (max. 20 caracteres).');
        }
        if ($pad < 4 || $pad > 12) {
            throw new ValidationException('La longitud de relleno debe estar entre 4 y 12 digitos.');
        }

        $id = $this->fiscalRepo->createSeries([
            'tipo_documento' => $docType,
            'codigo_serie' => $seriesCode,
            'prefijo' => $prefix,
            'longitud_relleno' => $pad,
            'es_contingencia' => $isContingency,
            'rango_control_desde' => $rangeFrom,
            'rango_control_hasta' => $rangeTo,
            'activo' => true,
        ]);

        $created = $this->fiscalRepo->findSeriesById($id);
        $this->auditLogger->record(
            userId: (int) $actor['id'],
            action: 'fiscal.serie.crear',
            entityType: 'series_fiscales',
            entityId: $id,
            before: null,
            after: $created,
            ipAddress: $ip,
        );

        return $created ?? [];
    }

    /**
     * @param array<string, mixed> $filters
     * @return list<array<string, mixed>>
     */
    public function listDocuments(array $filters): array
    {
        return $this->fiscalRepo->listDocuments($filters);
    }

    /**
     * @return array<string, mixed>
     */
    public function getDocumentDetail(int $id): array
    {
        $doc = $this->fiscalRepo->findDocumentById($id);
        if ($doc === null) {
            throw new NotFoundException('Documento fiscal no encontrado.');
        }
        $doc['transmisiones'] = $this->fiscalRepo->listTransmissionsByDocument($id);
        return $doc;
    }

    /**
     * Emite una Factura Fiscal independiente y sin saltos a partir de una venta completada (FIS-01 + FIS-02).
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function emitInvoiceFromSale(array $payload, array $actor, string $ip): array
    {
        $saleId = (int) ($payload['venta_id'] ?? 0);
        if ($saleId <= 0) {
            throw new ValidationException('Indica el ID de la venta a fiscalizar.');
        }
        $seriesId = isset($payload['serie_fiscal_id']) && $payload['serie_fiscal_id'] !== ''
            ? (int) $payload['serie_fiscal_id']
            : null;
        $simulateFail = (bool) ($payload['simular_fallo_imprenta'] ?? false);

        $sale = $this->saleRepo->findSaleHeaderById($saleId);
        if ($sale === null) {
            throw new NotFoundException('Venta no encontrada.');
        }
        if ((string) $sale['estado'] !== 'completada') {
            throw new DomainException('Solo se pueden fiscalizar ventas en estado completada.', 409, 'SALE_NOT_COMPLETADA');
        }
        if ($this->fiscalRepo->findInvoiceBySaleId($saleId) !== null) {
            throw new DomainException('Esta venta ya posee una factura fiscal emitida.', 409, 'SALE_ALREADY_FISCALIZED');
        }

        $saleLines = $this->saleRepo->findSaleLines($saleId);
        $buckets = FiscalDocumentBuilder::classifyTaxBucketsVes($saleLines);
        $baseIgtfUsd = (string) $sale['base_igtf_usd'];
        $baseIgtfVes = Decimal::isPositive($baseIgtfUsd, Decimal::MONEY_SCALE)
            ? Decimal::toVes($baseIgtfUsd, (string) $sale['tasa_bcv'], Decimal::MONEY_SCALE)
            : '0.00';

        $clientDoc = ($sale['cliente_tipo_documento'] ?? null) !== null && ($sale['cliente_numero_documento'] ?? null) !== null
            ? (string) $sale['cliente_tipo_documento'] . '-' . (string) $sale['cliente_numero_documento']
            : 'V-00000000';
        $clientName = (string) ($sale['cliente_nombre'] ?? 'CONSUMIDOR FINAL');

        return $this->issueAndTransmitDocument(
            docType: 'factura',
            isContingency: false,
            seriesId: $seriesId,
            manualControlNumber: null,
            originDoc: null,
            saleId: $saleId,
            creditNoteId: null,
            debitNoteId: null,
            clientId: $sale['cliente_id'] !== null ? (int) $sale['cliente_id'] : null,
            clientDoc: $clientDoc,
            clientName: $clientName,
            bcvRate: (string) $sale['tasa_bcv'],
            amounts: [
                'subtotal_ves' => (string) $sale['subtotal_ves'],
                'exento_ves' => $buckets['exento_ves'],
                'base_imponible_general_ves' => $buckets['base_imponible_general_ves'],
                'iva_general_ves' => $buckets['iva_general_ves'],
                'base_imponible_reducida_ves' => $buckets['base_imponible_reducida_ves'],
                'iva_reducido_ves' => $buckets['iva_reducido_ves'],
                'base_igtf_ves' => $baseIgtfVes,
                'igtf_ves' => (string) $sale['igtf_ves'],
                'total_ves' => (string) $sale['total_ves'],
                'total_usd' => (string) $sale['total_usd'],
            ],
            reason: null,
            dispatchData: null,
            actor: $actor,
            ip: $ip,
            simulateFail: $simulateFail,
        );
    }

    /**
     * Emite Nota de Credito o Nota de Debito fiscal con vinculacion OBLIGATORIA a factura y numero de control origen (FIS-06).
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function emitFiscalAdjustmentNote(string $docType, array $payload, array $actor, string $ip): array
    {
        if (!in_array($docType, ['nota_credito', 'nota_debito'], true)) {
            throw new ValidationException('Tipo de nota fiscal invalido.');
        }

        $originId = (int) ($payload['documento_origen_id'] ?? 0);
        if ($originId <= 0) {
            throw new ValidationException('Toda Nota de Credito o Debito fiscal exige indicar documento_origen_id (factura origen).');
        }
        $originDoc = $this->fiscalRepo->findDocumentById($originId);
        if ($originDoc === null || (string) $originDoc['tipo_documento'] !== 'factura') {
            throw new NotFoundException('La factura fiscal de origen no existe.');
        }
        if (empty($originDoc['numero_control'])) {
            throw new DomainException(
                'La factura fiscal origen aun no tiene numero de control asignado. Transmitela antes de emitir notas fiscales.',
                409,
                'ORIGIN_MISSING_CONTROL_NUMBER',
            );
        }

        $reason = trim((string) ($payload['motivo_emision'] ?? $payload['motivo'] ?? ''));
        if ($reason === '' || mb_strlen($reason) > 255) {
            throw new ValidationException('Indica el motivo fiscal de la nota (maximo 255 caracteres).');
        }

        $baseUsdRaw = str_replace(',', '.', trim((string) ($payload['base_imponible_usd'] ?? '')));
        $taxRateRaw = str_replace(',', '.', trim((string) ($payload['tasa_iva'] ?? '16.0000')));
        if ($baseUsdRaw === '' || !Decimal::isPositive($baseUsdRaw, 2)) {
            throw new ValidationException('Ingresa una base imponible USD mayor a 0.');
        }

        $bcvRate = (string) $originDoc['tasa_bcv'];
        $baseUsd = Decimal::roundHalfUp($baseUsdRaw, Decimal::MONEY_SCALE);
        $taxRate = Decimal::roundHalfUp($taxRateRaw === '' ? '0.0000' : $taxRateRaw, Decimal::RATE_SCALE);
        $ivaUsd = Decimal::isPositive($taxRate, Decimal::RATE_SCALE)
            ? Decimal::mul($baseUsd, Decimal::div($taxRate, '100', 6), Decimal::MONEY_SCALE)
            : '0.00';
        $totalUsd = Decimal::add($baseUsd, $ivaUsd, Decimal::MONEY_SCALE);

        $baseVes = Decimal::toVes($baseUsd, $bcvRate, Decimal::MONEY_SCALE);
        $ivaVes = Decimal::toVes($ivaUsd, $bcvRate, Decimal::MONEY_SCALE);
        $totalVes = Decimal::add($baseVes, $ivaVes, Decimal::MONEY_SCALE);

        $buckets = FiscalDocumentBuilder::classifyTaxBucketsVes([[
            'total_linea_ves' => $totalVes,
            'impuesto_iva_ves' => $ivaVes,
            'tasa_impuesto_historico' => $taxRate,
        ]]);

        return $this->issueAndTransmitDocument(
            docType: $docType,
            isContingency: false,
            seriesId: isset($payload['serie_fiscal_id']) && $payload['serie_fiscal_id'] !== '' ? (int) $payload['serie_fiscal_id'] : null,
            manualControlNumber: null,
            originDoc: $originDoc,
            saleId: $originDoc['venta_id'],
            creditNoteId: isset($payload['nota_credito_id']) && $payload['nota_credito_id'] !== '' ? (int) $payload['nota_credito_id'] : null,
            debitNoteId: isset($payload['nota_debito_id']) && $payload['nota_debito_id'] !== '' ? (int) $payload['nota_debito_id'] : null,
            clientId: $originDoc['cliente_id'],
            clientDoc: (string) ($originDoc['cliente_documento'] ?? 'V-00000000'),
            clientName: (string) ($originDoc['cliente_nombre'] ?? 'CONSUMIDOR FINAL'),
            bcvRate: $bcvRate,
            amounts: [
                'subtotal_ves' => $baseVes,
                'exento_ves' => $buckets['exento_ves'],
                'base_imponible_general_ves' => $buckets['base_imponible_general_ves'],
                'iva_general_ves' => $buckets['iva_general_ves'],
                'base_imponible_reducida_ves' => $buckets['base_imponible_reducida_ves'],
                'iva_reducido_ves' => $buckets['iva_reducido_ves'],
                'base_igtf_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => $totalVes,
                'total_usd' => $totalUsd,
            ],
            reason: $reason,
            dispatchData: null,
            actor: $actor,
            ip: $ip,
            simulateFail: (bool) ($payload['simular_fallo_imprenta'] ?? false),
        );
    }

    /**
     * Emite Guia de Despacho fiscal (FIS-06) con direccion origen/destino, transportista, placa y vinculo opcional a factura.
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function emitDispatchGuide(array $payload, array $actor, string $ip): array
    {
        $originAddress = trim((string) ($payload['direccion_origen'] ?? ''));
        $destAddress = trim((string) ($payload['direccion_destino'] ?? ''));
        $carrier = trim((string) ($payload['transportista'] ?? ''));
        $plate = strtoupper(trim((string) ($payload['placa_vehiculo'] ?? '')));
        $driver = trim((string) ($payload['conductor'] ?? ''));
        $itemsDesc = trim((string) ($payload['descripcion_carga'] ?? ''));

        if ($originAddress === '' || $destAddress === '' || $itemsDesc === '') {
            throw new ValidationException('La guia de despacho exige direccion_origen, direccion_destino y descripcion_carga.');
        }

        $originDoc = null;
        if (isset($payload['documento_origen_id']) && $payload['documento_origen_id'] !== '') {
            $originDoc = $this->fiscalRepo->findDocumentById((int) $payload['documento_origen_id']);
            if ($originDoc === null) {
                throw new NotFoundException('Factura origen indicada no existe.');
            }
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        $bcvRate = $originDoc !== null
            ? (string) $originDoc['tasa_bcv']
            : ($activeRateRow !== null ? Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE) : '1.0000');

        $clientDoc = trim((string) ($payload['cliente_documento'] ?? ($originDoc['cliente_documento'] ?? 'V-00000000')));
        $clientName = trim((string) ($payload['cliente_nombre'] ?? ($originDoc['cliente_nombre'] ?? 'TRASLADO INTERNO')));

        return $this->issueAndTransmitDocument(
            docType: 'guia_despacho',
            isContingency: false,
            seriesId: isset($payload['serie_fiscal_id']) && $payload['serie_fiscal_id'] !== '' ? (int) $payload['serie_fiscal_id'] : null,
            manualControlNumber: null,
            originDoc: $originDoc,
            saleId: $originDoc['venta_id'] ?? null,
            creditNoteId: null,
            debitNoteId: null,
            clientId: $originDoc['cliente_id'] ?? null,
            clientDoc: $clientDoc,
            clientName: $clientName,
            bcvRate: $bcvRate,
            amounts: [
                'subtotal_ves' => '0.00',
                'exento_ves' => '0.00',
                'base_imponible_general_ves' => '0.00',
                'iva_general_ves' => '0.00',
                'base_imponible_reducida_ves' => '0.00',
                'iva_reducido_ves' => '0.00',
                'base_igtf_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => '0.00',
                'total_usd' => '0.00',
            ],
            reason: mb_substr($itemsDesc, 0, 255),
            dispatchData: [
                'direccion_origen' => $originAddress,
                'direccion_destino' => $destAddress,
                'transportista' => $carrier,
                'placa_vehiculo' => $plate,
                'conductor' => $driver,
                'descripcion_carga' => $itemsDesc,
            ],
            actor: $actor,
            ip: $ip,
            simulateFail: (bool) ($payload['simular_fallo_imprenta'] ?? false),
        );
    }

    /**
     * Registra documento emitido manualmente en talonario fisico de contingencia y lo encola para transmision posterior (FIS-03).
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function registerContingencyDocument(array $payload, array $actor, string $ip): array
    {
        $docType = strtolower(trim((string) ($payload['tipo_documento'] ?? 'factura')));
        $manualControl = strtoupper(trim((string) ($payload['numero_control'] ?? '')));
        $reason = trim((string) ($payload['motivo_contingencia'] ?? 'Falla electrica / conectividad (SNAT/2026/00093)'));
        $clientDoc = strtoupper(trim((string) ($payload['cliente_documento'] ?? 'V-00000000')));
        $clientName = trim((string) ($payload['cliente_nombre'] ?? 'CONSUMIDOR FINAL'));
        $totalUsdRaw = str_replace(',', '.', trim((string) ($payload['total_usd'] ?? '')));
        $taxRateRaw = str_replace(',', '.', trim((string) ($payload['tasa_iva'] ?? '16.0000')));
        $seriesId = isset($payload['serie_fiscal_id']) && $payload['serie_fiscal_id'] !== '' ? (int) $payload['serie_fiscal_id'] : null;

        if (!in_array($docType, FiscalDocumentBuilder::ALLOWED_DOC_TYPES, true)) {
            throw new ValidationException('Tipo de documento invalido para contingencia.');
        }
        if ($manualControl === '' || mb_strlen($manualControl) > 50) {
            throw new ValidationException('Debes indicar el numero_control impreso del talonario fisico autorizado.');
        }
        if ($totalUsdRaw === '' || !Decimal::isPositive($totalUsdRaw, 2)) {
            throw new ValidationException('Ingresa un monto total USD mayor a 0.');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('Configura la tasa BCV vigente antes de registrar contingencia.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $bcvRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);
        $totalUsd = Decimal::roundHalfUp($totalUsdRaw, Decimal::MONEY_SCALE);
        $totalVes = Decimal::toVes($totalUsd, $bcvRate, Decimal::MONEY_SCALE);
        $taxRate = Decimal::roundHalfUp($taxRateRaw === '' ? '0.0000' : $taxRateRaw, Decimal::RATE_SCALE);

        // Desglose inverso exacto desde total VES
        if (Decimal::isPositive($taxRate, Decimal::RATE_SCALE)) {
            $divisor = Decimal::add('1.000000', Decimal::div($taxRate, '100', 6), 6);
            $baseVes = Decimal::div($totalVes, $divisor, Decimal::MONEY_SCALE);
            $ivaVes = Decimal::sub($totalVes, $baseVes, Decimal::MONEY_SCALE);
        } else {
            $baseVes = $totalVes;
            $ivaVes = '0.00';
        }

        $buckets = FiscalDocumentBuilder::classifyTaxBucketsVes([[
            'total_linea_ves' => $totalVes,
            'impuesto_iva_ves' => $ivaVes,
            'tasa_impuesto_historico' => $taxRate,
        ]]);

        return $this->issueAndTransmitDocument(
            docType: $docType,
            isContingency: true,
            seriesId: $seriesId,
            manualControlNumber: $manualControl,
            originDoc: null,
            saleId: isset($payload['venta_id']) && $payload['venta_id'] !== '' ? (int) $payload['venta_id'] : null,
            creditNoteId: null,
            debitNoteId: null,
            clientId: isset($payload['cliente_id']) && $payload['cliente_id'] !== '' ? (int) $payload['cliente_id'] : null,
            clientDoc: $clientDoc,
            clientName: $clientName,
            bcvRate: $bcvRate,
            amounts: [
                'subtotal_ves' => $baseVes,
                'exento_ves' => $buckets['exento_ves'],
                'base_imponible_general_ves' => $buckets['base_imponible_general_ves'],
                'iva_general_ves' => $buckets['iva_general_ves'],
                'base_imponible_reducida_ves' => $buckets['base_imponible_reducida_ves'],
                'iva_reducido_ves' => $buckets['iva_reducido_ves'],
                'base_igtf_ves' => '0.00',
                'igtf_ves' => '0.00',
                'total_ves' => $totalVes,
                'total_usd' => $totalUsd,
            ],
            reason: mb_substr($reason, 0, 255),
            dispatchData: null,
            actor: $actor,
            ip: $ip,
            simulateFail: false,
        );
    }

    /**
     * Reintenta transmision de un documento en estado error / pendiente / contingencia_pendiente (FIS-02 + FIS-03).
     *
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function retryTransmission(int $documentId, array $actor, string $ip, bool $simulateFail = false): array
    {
        $doc = $this->fiscalRepo->findDocumentById($documentId);
        if ($doc === null) {
            throw new NotFoundException('Documento fiscal no encontrado.');
        }
        if (in_array((string) $doc['estado_transmision'], ['emitido', 'contingencia_transmitida'], true)) {
            throw new DomainException('Este documento fiscal ya fue transmitido exitosamente.', 409, 'ALREADY_TRANSMITTED');
        }

        $adapter = $this->resolveDigitalPrinterAdapter($simulateFail);
        $canonical = is_array($doc['payload_conservacion'] ?? null) ? $doc['payload_conservacion'] : [];
        $canonical['documento_fiscal_id'] = (int) $doc['id'];
        $canonical['numero_control'] = $doc['numero_control'];
        $canonical['hash_sha256'] = $doc['hash_sha256'];

        $result = $adapter->assignAndTransmit($canonical);
        $attempt = (int) $doc['intentos_transmision'] + 1;
        $isContingencyDoc = (string) $doc['modalidad'] === 'contingencia_manual';

        $this->pdo->beginTransaction();
        try {
            $nextStatus = $result->success
                ? ($isContingencyDoc ? 'contingencia_transmitida' : 'emitido')
                : ($isContingencyDoc ? 'contingencia_pendiente' : 'error');

            $this->fiscalRepo->updateTransmissionOutcome(
                documentId: $documentId,
                status: $nextStatus,
                controlNumber: $result->numeroControl,
                validationCode: $result->codigoValidacion,
                qrUrl: $result->urlQr,
                provider: $adapter->getProviderCode(),
                attempts: $attempt,
                lastError: $result->errorMessage,
                transmittedAt: $result->success ? (new \DateTimeImmutable('now'))->format('Y-m-d H:i:s') : null,
            );

            $this->fiscalRepo->insertTransmissionLog(
                documentId: $documentId,
                provider: $adapter->getProviderCode(),
                attemptNumber: $attempt,
                success: $result->success,
                httpStatus: $result->httpStatus,
                responsePayload: $result->rawResponse,
                errorMessage: $result->errorMessage,
            );

            if ($result->success && $doc['venta_id'] !== null && (string) $doc['tipo_documento'] === 'factura') {
                $this->fiscalRepo->syncSaleFiscalStatus((int) $doc['venta_id'], 'impresa', (string) $doc['numero_documento']);
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'fiscal.transmitir',
                entityType: 'documentos_fiscales',
                entityId: $documentId,
                before: ['estado_transmision' => $doc['estado_transmision']],
                after: ['estado_transmision' => $nextStatus, 'numero_control' => $result->numeroControl],
                ipAddress: $ip,
            );
            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        return $this->getDocumentDetail($documentId);
    }

    /**
     * Procesa en lote toda la cola de documentos pendientes / contingencia (FIS-03).
     *
     * @param array<string, mixed> $actor
     * @return array{procesados: int, exitosos: int, fallidos: int}
     */
    public function flushContingencyQueue(array $actor, string $ip): array
    {
        $rows = $this->fiscalRepo->listPendingTransmissionIds(50);
        $processed = 0;
        $ok = 0;
        $failed = 0;

        foreach ($rows as $row) {
            $processed++;
            $updated = $this->retryTransmission((int) $row['id'], $actor, $ip, false);
            if (in_array((string) $updated['estado_transmision'], ['emitido', 'contingencia_transmitida'], true)) {
                $ok++;
            } else {
                $failed++;
            }
        }

        return [
            'procesados' => $processed,
            'exitosos' => $ok,
            'fallidos' => $failed,
        ];
    }

    /**
     * @param array<string, mixed>|null $originDoc
     * @param array<string, string> $amounts
     * @param array<string, mixed>|null $dispatchData
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    private function issueAndTransmitDocument(
        string $docType,
        bool $isContingency,
        ?int $seriesId,
        ?string $manualControlNumber,
        ?array $originDoc,
        ?int $saleId,
        ?int $creditNoteId,
        ?int $debitNoteId,
        ?int $clientId,
        string $clientDoc,
        string $clientName,
        string $bcvRate,
        array $amounts,
        ?string $reason,
        ?array $dispatchData,
        array $actor,
        string $ip,
        bool $simulateFail,
    ): array {
        $merchantSettings = $this->settingsRepo->getByKeys([
            'comercio.nombre',
            'comercio.rif',
            'comercio.direccion',
            'fiscal.imprenta_proveedor',
            'fiscal.imprenta_rif',
            'fiscal.imprenta_providencia',
        ]);

        $now = (new \DateTimeImmutable('now'))->format('Y-m-d H:i:s');
        $docId = 0;

        $this->pdo->beginTransaction();
        try {
            $series = $this->fiscalRepo->lockActiveSeriesForType($docType, $isContingency, $seriesId);
            if ($series === null) {
                throw new DomainException(
                    sprintf('No existe una serie fiscal activa para "%s" (%s).', $docType, $isContingency ? 'contingencia' : 'normal'),
                    422,
                    'MISSING_FISCAL_SERIES',
                );
            }

            if ($isContingency && $manualControlNumber !== null) {
                if (!FiscalDocumentBuilder::isControlNumberWithinRange(
                    $manualControlNumber,
                    $series['rango_control_desde'],
                    $series['rango_control_hasta'],
                )) {
                    throw new ValidationException('El numero de control manual esta fuera del rango autorizado en el talonario de contingencia.');
                }
            }

            $nextSeq = (int) $series['ultimo_correlativo'] + 1;
            $docNumber = FiscalDocumentBuilder::formatCorrelative(
                (string) $series['prefijo'],
                $nextSeq,
                (int) $series['longitud_relleno'],
            );
            $this->fiscalRepo->incrementSeriesCorrelative((int) $series['id'], $nextSeq);

            $preservationPayload = [
                'normativa' => 'SNAT/2026/00093',
                'providencia_imprenta' => (string) ($merchantSettings['fiscal.imprenta_providencia'] ?? 'SNAT/2024/000102'),
                'emisor' => [
                    'nombre' => (string) ($merchantSettings['comercio.nombre'] ?? 'Mostra'),
                    'rif' => (string) ($merchantSettings['comercio.rif'] ?? ''),
                    'direccion' => (string) ($merchantSettings['comercio.direccion'] ?? ''),
                ],
                'tipo_documento' => $docType,
                'serie' => (string) $series['codigo_serie'],
                'numero_documento' => $docNumber,
                'numero_control_manual' => $manualControlNumber,
                'fecha_emision' => $now,
                'tasa_bcv' => $bcvRate,
                'receptor' => [
                    'documento' => $clientDoc,
                    'nombre' => $clientName,
                ],
                'documento_origen' => $originDoc !== null ? [
                    'numero_documento' => (string) $originDoc['numero_documento'],
                    'numero_control' => (string) $originDoc['numero_control'],
                ] : null,
                'montos_ves' => $amounts,
                'motivo_emision' => $reason,
                'datos_despacho' => $dispatchData,
            ];
            $canonical = FiscalDocumentBuilder::canonicalizeForPreservation($preservationPayload);

            $docId = $this->fiscalRepo->insertDocument([
                'serie_fiscal_id' => (int) $series['id'],
                'tipo_documento' => $docType,
                'numero_documento' => $docNumber,
                'numero_control' => $manualControlNumber,
                'modalidad' => $isContingency ? 'contingencia_manual' : 'imprenta_digital',
                'estado_transmision' => $isContingency ? 'contingencia_pendiente' : 'pendiente',
                'venta_id' => $saleId,
                'nota_credito_id' => $creditNoteId,
                'nota_debito_id' => $debitNoteId,
                'documento_origen_id' => $originDoc !== null ? (int) $originDoc['id'] : null,
                'numero_documento_origen' => $originDoc !== null ? (string) $originDoc['numero_documento'] : null,
                'numero_control_origen' => $originDoc !== null ? (string) $originDoc['numero_control'] : null,
                'cliente_id' => $clientId,
                'cliente_documento' => $clientDoc,
                'cliente_nombre' => $clientName,
                'tasa_bcv' => $bcvRate,
                'subtotal_ves' => $amounts['subtotal_ves'],
                'exento_ves' => $amounts['exento_ves'],
                'base_imponible_general_ves' => $amounts['base_imponible_general_ves'],
                'iva_general_ves' => $amounts['iva_general_ves'],
                'base_imponible_reducida_ves' => $amounts['base_imponible_reducida_ves'],
                'iva_reducido_ves' => $amounts['iva_reducido_ves'],
                'base_igtf_ves' => $amounts['base_igtf_ves'],
                'igtf_ves' => $amounts['igtf_ves'],
                'total_ves' => $amounts['total_ves'],
                'total_usd' => $amounts['total_usd'],
                'motivo_emision' => $reason,
                'datos_despacho_json' => $dispatchData !== null
                    ? json_encode($dispatchData, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)
                    : null,
                'proveedor_imprenta' => $isContingency ? 'talonario_fisico' : (string) ($merchantSettings['fiscal.imprenta_proveedor'] ?? 'sandbox_local'),
                'payload_conservacion_json' => $canonical['json'],
                'hash_sha256' => $canonical['hash_sha256'],
                'fecha_emision' => $now,
                'usuario_id' => (int) $actor['id'],
            ]);

            if ($saleId !== null && $docType === 'factura') {
                $this->fiscalRepo->syncSaleFiscalStatus($saleId, 'pendiente', $docNumber);
            }

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: $isContingency ? 'fiscal.contingencia.registrar' : 'fiscal.documento.emitir',
                entityType: 'documentos_fiscales',
                entityId: $docId,
                before: null,
                after: [
                    'tipo_documento' => $docType,
                    'numero_documento' => $docNumber,
                    'numero_control' => $manualControlNumber,
                    'hash_sha256' => $canonical['hash_sha256'],
                ],
                ipAddress: $ip,
            );

            $this->pdo->commit();
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }

        // En contingencia queda encolado en contingencia_pendiente para transmision posterior
        if ($isContingency) {
            return $this->getDocumentDetail($docId);
        }

        // En modo Imprenta Digital transmite de inmediato fuera de la transaccion de correlativo
        return $this->retryTransmission($docId, $actor, $ip, $simulateFail);
    }

    /**
     * Libro de Ventas SENIAT en Bolivares (snapshot BCV historico) + retenciones (FIS-04).
     *
     * @return array<string, mixed>
     */
    public function getSalesBook(string $from, string $to, bool $includeUsdRef = true): array
    {
        [$cleanFrom, $cleanTo] = self::normalizeDateRange($from, $to);
        $docs = $this->fiscalRepo->listDocumentsForSalesBook($cleanFrom, $cleanTo);
        $rets = $this->fiscalRepo->listRetentionsForPeriod($cleanFrom, $cleanTo);
        $book = FiscalLedgerBuilder::buildSalesBook($docs, $rets, $includeUsdRef);

        return [
            'periodo' => ['desde' => $cleanFrom, 'hasta' => $cleanTo],
            'moneda_oficial' => 'VES',
            'incluye_ref_usd' => $includeUsdRef,
            ...$book,
        ];
    }

    /**
     * @return array{filename: string, content_type: string, body: string}
     */
    public function exportSalesBook(string $from, string $to, string $format, bool $includeUsdRef = true): array
    {
        $book = $this->getSalesBook($from, $to, $includeUsdRef);
        $merchant = $this->settingsRepo->getByKeys(['comercio.nombre', 'comercio.rif']);
        $headers = [
            'Fecha', 'Tipo', 'Nro Documento', 'Nro Control', 'Doc Afectado',
            'CI/RIF', 'Cliente', 'Estado', 'Tasa BCV', 'Exento Bs',
            'BI General Bs', 'IVA General Bs', 'BI Reducida Bs', 'IVA Reducido Bs',
            'Base IGTF Bs', 'IGTF Bs', 'Total Bs',
        ];
        if ($includeUsdRef) {
            $headers[] = 'Ref USD';
        }

        $rows = array_map(static function (array $r) use ($includeUsdRef): array {
            $line = [
                (string) $r['fecha'], (string) $r['tipo_documento'], (string) $r['numero_documento'],
                (string) $r['numero_control'], (string) $r['documento_afectado'], (string) $r['cliente_documento'],
                (string) $r['cliente_nombre'], (string) $r['estado'], (string) $r['tasa_bcv'],
                (string) $r['exento_ves'], (string) $r['base_general_ves'], (string) $r['iva_general_ves'],
                (string) $r['base_reducida_ves'], (string) $r['iva_reducido_ves'],
                (string) $r['base_igtf_ves'], (string) $r['igtf_ves'], (string) $r['total_ves'],
            ];
            if ($includeUsdRef) {
                $line[] = (string) ($r['total_usd_ref'] ?? '0.00');
            }
            return $line;
        }, $book['filas']);

        $fmt = strtolower(trim($format)) === 'txt' ? 'txt' : 'csv';
        if ($fmt === 'txt') {
            return [
                'filename' => sprintf('libro_ventas_%s_%s.txt', $book['periodo']['desde'], $book['periodo']['hasta']),
                'content_type' => 'text/plain; charset=utf-8',
                'body' => FiscalLedgerBuilder::toStructuredTxt(
                    'LIBRO DE VENTAS SENIAT (BS)',
                    (string) ($merchant['comercio.nombre'] ?? 'Mostra'),
                    (string) ($merchant['comercio.rif'] ?? ''),
                    $book['periodo']['desde'],
                    $book['periodo']['hasta'],
                    $headers,
                    $rows,
                    $book['totales'],
                ),
            ];
        }

        return [
            'filename' => sprintf('libro_ventas_%s_%s.csv', $book['periodo']['desde'], $book['periodo']['hasta']),
            'content_type' => 'text/csv; charset=utf-8',
            'body' => FiscalLedgerBuilder::toSafeCsv($headers, $rows),
        ];
    }

    /**
     * Libro de Compras SENIAT en Bolivares exactos (FIS-04).
     *
     * @return array<string, mixed>
     */
    public function getPurchasesBook(string $from, string $to, bool $includeUsdRef = true): array
    {
        [$cleanFrom, $cleanTo] = self::normalizeDateRange($from, $to);
        $purchases = $this->fiscalRepo->listPurchasesForBook($cleanFrom, $cleanTo);
        $book = FiscalLedgerBuilder::buildPurchasesBook($purchases, $includeUsdRef);

        return [
            'periodo' => ['desde' => $cleanFrom, 'hasta' => $cleanTo],
            'moneda_oficial' => 'VES',
            'incluye_ref_usd' => $includeUsdRef,
            ...$book,
        ];
    }

    /**
     * @return array{filename: string, content_type: string, body: string}
     */
    public function exportPurchasesBook(string $from, string $to, string $format, bool $includeUsdRef = true): array
    {
        $book = $this->getPurchasesBook($from, $to, $includeUsdRef);
        $merchant = $this->settingsRepo->getByKeys(['comercio.nombre', 'comercio.rif']);
        $headers = [
            'Fecha Factura', 'Nro Compra', 'Factura Proveedor', 'Control Proveedor',
            'RIF Proveedor', 'Proveedor', 'Estado', 'Tasa BCV',
            'Subtotal Bs', 'IVA Bs', 'Total Bs',
        ];
        if ($includeUsdRef) {
            $headers[] = 'Ref USD';
        }

        $rows = array_map(static function (array $r) use ($includeUsdRef): array {
            $line = [
                (string) $r['fecha_factura'], (string) $r['numero_compra'],
                (string) $r['numero_factura_proveedor'], (string) $r['numero_control_proveedor'],
                (string) $r['proveedor_documento'], (string) $r['proveedor_nombre'],
                (string) $r['estado'], (string) $r['tasa_bcv'],
                (string) $r['subtotal_ves'], (string) $r['impuesto_iva_ves'], (string) $r['total_ves'],
            ];
            if ($includeUsdRef) {
                $line[] = (string) ($r['total_usd_ref'] ?? '0.00');
            }
            return $line;
        }, $book['filas']);

        $fmt = strtolower(trim($format)) === 'txt' ? 'txt' : 'csv';
        if ($fmt === 'txt') {
            return [
                'filename' => sprintf('libro_compras_%s_%s.txt', $book['periodo']['desde'], $book['periodo']['hasta']),
                'content_type' => 'text/plain; charset=utf-8',
                'body' => FiscalLedgerBuilder::toStructuredTxt(
                    'LIBRO DE COMPRAS SENIAT (BS)',
                    (string) ($merchant['comercio.nombre'] ?? 'Mostra'),
                    (string) ($merchant['comercio.rif'] ?? ''),
                    $book['periodo']['desde'],
                    $book['periodo']['hasta'],
                    $headers,
                    $rows,
                    $book['totales'],
                ),
            ];
        }

        return [
            'filename' => sprintf('libro_compras_%s_%s.csv', $book['periodo']['desde'], $book['periodo']['hasta']),
            'content_type' => 'text/csv; charset=utf-8',
            'body' => FiscalLedgerBuilder::toSafeCsv($headers, $rows),
        ];
    }

    /**
     * Lista archivos historicos fiscales (retencion 10 anos, FIS-07).
     *
     * @return list<array<string, mixed>>
     */
    public function listHistoricalArchives(): array
    {
        return $this->fiscalRepo->listHistoricalArchives();
    }

    /**
     * Genera paquete ZIP con documentos JSON, libros fiscales CSV/TXT y manifiesto SHA-256,
     * opcionalmente cifrado en AES-256-GCM para conservacion legal de 10 anos (FIS-07).
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createHistoricalArchive(array $payload, array $actor, string $ip): array
    {
        [$from, $to] = self::normalizeDateRange(
            (string) ($payload['desde'] ?? ''),
            (string) ($payload['hasta'] ?? ''),
        );

        $cfg = $this->settingsRepo->getByKeys([
            'comercio.nombre',
            'comercio.rif',
            'fiscal.retencion_anos',
            'fiscal.archivo_cifrado_habilitado',
        ]);
        $retentionYears = max(10, (int) ($cfg['fiscal.retencion_anos'] ?? 10));
        $encrypt = array_key_exists('cifrar', $payload)
            ? (bool) $payload['cifrar']
            : in_array(strtolower((string) ($cfg['fiscal.archivo_cifrado_habilitado'] ?? 'true')), ['1', 'true'], true);

        $salesDocs = $this->fiscalRepo->listDocumentsForSalesBook($from, $to);
        $salesCsv = $this->exportSalesBook($from, $to, 'csv', true);
        $salesTxt = $this->exportSalesBook($from, $to, 'txt', true);
        $purchasesCsv = $this->exportPurchasesBook($from, $to, 'csv', true);
        $purchasesTxt = $this->exportPurchasesBook($from, $to, 'txt', true);

        $entries = [
            'libros/' . $salesCsv['filename'] => $salesCsv['body'],
            'libros/' . $salesTxt['filename'] => $salesTxt['body'],
            'libros/' . $purchasesCsv['filename'] => $purchasesCsv['body'],
            'libros/' . $purchasesTxt['filename'] => $purchasesTxt['body'],
        ];
        foreach ($salesDocs as $doc) {
            $docKey = preg_replace('/[^A-Za-z0-9_-]/', '_', (string) $doc['numero_documento']) ?: ('doc_' . $doc['id']);
            $entries['documentos/' . $docKey . '.json'] = (string) $doc['payload_conservacion_json'];
        }

        $retainUntil = (new \DateTimeImmutable($to))->modify("+{$retentionYears} years")->format('Y-m-d');
        $packed = FiscalArchiveCrypto::buildVerifiableZip($entries, [
            'comercio' => $cfg['comercio.nombre'] ?? 'Mostra',
            'rif' => $cfg['comercio.rif'] ?? '',
            'periodo_desde' => $from,
            'periodo_hasta' => $to,
            'retener_hasta' => $retainUntil,
            'total_documentos' => count($salesDocs),
        ]);

        $finalBytes = $packed['zip_bytes'];
        $extension = 'zip';
        if ($encrypt) {
            $secret = $this->resolveArchiveSecret();
            $finalBytes = FiscalArchiveCrypto::encryptBytes($finalBytes, $secret);
            $extension = 'zip.enc';
        }

        $code = sprintf('ARC-%s-%s', date('Ymd'), strtoupper(bin2hex(random_bytes(3))));
        $relPath = sprintf('storage/fiscal_archives/%s.%s', $code, $extension);
        $absPath = dirname(__DIR__, 3) . '/' . $relPath;
        $dir = dirname($absPath);
        if (!is_dir($dir) && !mkdir($dir, 0770, true) && !is_dir($dir)) {
            throw new DomainException('No se pudo crear el directorio local de archivos fiscales.', 500, 'ARCHIVE_DIR_ERROR');
        }
        if (file_put_contents($absPath, $finalBytes) === false) {
            throw new DomainException('No se pudo escribir el archivo historico fiscal en disco.', 500, 'ARCHIVE_WRITE_ERROR');
        }

        $packageHash = hash('sha256', $finalBytes);
        $id = $this->fiscalRepo->insertHistoricalArchive([
            'codigo_archivo' => $code,
            'periodo_desde' => $from,
            'periodo_hasta' => $to,
            'retener_hasta' => $retainUntil,
            'total_documentos' => count($salesDocs),
            'ruta_relativa' => $relPath,
            'tamano_bytes' => strlen($finalBytes),
            'cifrado_aes_gcm' => $encrypt,
            'hash_paquete_sha256' => $packageHash,
            'manifiesto_json' => json_encode($packed['manifiesto'], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR),
            'creado_por' => (int) ($actor['id'] ?? 0),
        ]);

        $this->auditLogger->record(
            userId: (int) ($actor['id'] ?? 0),
            action: 'fiscal.archivo.crear',
            entityType: 'archivos_historicos_fiscales',
            entityId: $id,
            before: null,
            after: [
                'codigo_archivo' => $code,
                'retener_hasta' => $retainUntil,
                'cifrado_aes_gcm' => $encrypt,
                'hash_paquete_sha256' => $packageHash,
            ],
            ipAddress: $ip,
        );

        return $this->fiscalRepo->findHistoricalArchiveById($id) ?? [];
    }

    /**
     * Verifica la integridad fisica y criptografica de un archivo historico fiscal (FIS-07).
     *
     * @return array<string, mixed>
     */
    public function verifyHistoricalArchive(int $id): array
    {
        $record = $this->fiscalRepo->findHistoricalArchiveById($id);
        if ($record === null) {
            throw new NotFoundException('Archivo historico fiscal no encontrado.');
        }

        $absPath = dirname(__DIR__, 3) . '/' . ltrim((string) $record['ruta_relativa'], '/');
        if (!is_file($absPath)) {
            return [
                'id' => $id,
                'codigo_archivo' => $record['codigo_archivo'],
                'integro' => false,
                'archivo_presente' => false,
                'hash_coincide' => false,
                'cifrado_valido' => false,
                'detalle' => 'El archivo no existe en la ruta de almacenamiento local.',
            ];
        }

        $bytes = file_get_contents($absPath);
        if ($bytes === false) {
            return [
                'id' => $id,
                'codigo_archivo' => $record['codigo_archivo'],
                'integro' => false,
                'archivo_presente' => true,
                'hash_coincide' => false,
                'cifrado_valido' => false,
                'detalle' => 'No se pudo leer el archivo desde disco.',
            ];
        }

        $actualHash = hash('sha256', $bytes);
        $hashMatches = hash_equals((string) $record['hash_paquete_sha256'], $actualHash);
        $cryptoValid = true;
        $detail = 'Integridad verificada al 100% (SHA-256 coincide).';

        if ($record['cifrado_aes_gcm']) {
            try {
                FiscalArchiveCrypto::decryptBytes($bytes, $this->resolveArchiveSecret());
                $detail = 'Integridad verificada al 100% (SHA-256 + etiqueta AES-256-GCM valida).';
            } catch (Throwable $e) {
                $cryptoValid = false;
                $detail = $e->getMessage();
            }
        }

        return [
            'id' => $id,
            'codigo_archivo' => $record['codigo_archivo'],
            'integro' => $hashMatches && $cryptoValid,
            'archivo_presente' => true,
            'hash_coincide' => $hashMatches,
            'cifrado_valido' => $cryptoValid,
            'hash_esperado' => $record['hash_paquete_sha256'],
            'hash_actual' => $actualHash,
            'detalle' => $detail,
        ];
    }

    /**
     * @return array{0: string, 1: string}
     */
    private static function normalizeDateRange(string $fromRaw, string $toRaw): array
    {
        $today = (new \DateTimeImmutable('today'))->format('Y-m-d');
        $monthStart = (new \DateTimeImmutable('first day of this month'))->format('Y-m-d');
        $from = trim($fromRaw) !== '' ? trim($fromRaw) : $monthStart;
        $to = trim($toRaw) !== '' ? trim($toRaw) : $today;

        if (preg_match('/^\d{4}-\d{2}-\d{2}$/', $from) !== 1 || preg_match('/^\d{4}-\d{2}-\d{2}$/', $to) !== 1) {
            throw new ValidationException('Las fechas deben tener formato YYYY-MM-DD.');
        }
        if ($from > $to) {
            throw new ValidationException('La fecha inicial no puede ser mayor que la fecha final.');
        }
        return [$from, $to];
    }

    private function resolveArchiveSecret(): string
    {
        $key = \PosCore\Core\Config\Env::get('FISCAL_ARCHIVE_KEY', '') ?? '';
        if ($key !== '') {
            return $key;
        }
        $fallback = \PosCore\Core\Config\Env::get('APP_SECRET', '') ?? '';
        if ($fallback !== '') {
            return $fallback;
        }
        throw new DomainException(
            'Define FISCAL_ARCHIVE_KEY o APP_SECRET en backend/.env para cifrar el archivo fiscal.',
            500,
            'MISSING_ARCHIVE_KEY',
        );
    }

    private function resolveDigitalPrinterAdapter(bool $simulateFail): DigitalPrinterAdapterInterface
    {
        $cfg = $this->settingsRepo->getByKeys([
            'fiscal.imprenta_proveedor',
            'fiscal.imprenta_url',
            'fiscal.imprenta_prefijo_control',
        ]);

        $provider = strtolower(trim((string) ($cfg['fiscal.imprenta_proveedor'] ?? 'sandbox_local')));
        if ($provider === 'http_generico' && !$simulateFail) {
            return new HttpDigitalPrinterAdapter((string) ($cfg['fiscal.imprenta_url'] ?? ''));
        }

        return new SandboxDigitalPrinterAdapter(
            controlPrefix: (string) ($cfg['fiscal.imprenta_prefijo_control'] ?? '00'),
            simulateFailure: $simulateFail,
        );
    }
}
