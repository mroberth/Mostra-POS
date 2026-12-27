<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

/**
 * Adaptador Sandbox local de Imprenta Digital (100% offline/deterministico) para pruebas y certificacion
 * antes de enchufar el proveedor autorizado definitivo (FIS-02).
 */
final class SandboxDigitalPrinterAdapter implements DigitalPrinterAdapterInterface
{
    public function __construct(
        private readonly string $controlPrefix = '00',
        private readonly bool $simulateFailure = false,
    ) {}

    public function getProviderCode(): string
    {
        return 'sandbox_local';
    }

    public function assignAndTransmit(array $canonicalPayload): DigitalPrinterResult
    {
        if ($this->simulateFailure) {
            return new DigitalPrinterResult(
                success: false,
                numeroControl: null,
                codigoValidacion: null,
                urlQr: null,
                httpStatus: 503,
                rawResponse: ['simulado' => true, 'codigo' => 'IMPRENTA_TEMPORALMENTE_NO_DISPONIBLE'],
                errorMessage: 'Imprenta Digital (sandbox) no disponible temporalmente. Reintenta la transmision.',
            );
        }

        $existingControl = isset($canonicalPayload['numero_control']) && trim((string) $canonicalPayload['numero_control']) !== ''
            ? trim((string) $canonicalPayload['numero_control'])
            : null;

        $docId = (int) ($canonicalPayload['documento_fiscal_id'] ?? 1);
        $prefix = preg_replace('/[^0-9A-Za-z]/', '', $this->controlPrefix) ?: '00';
        $controlNumber = $existingControl ?? sprintf('%s-%08d', $prefix, max(1, $docId));

        $seed = json_encode([
            'control' => $controlNumber,
            'numero' => $canonicalPayload['numero_documento'] ?? '',
            'hash' => $canonicalPayload['hash_sha256'] ?? '',
        ], JSON_UNESCAPED_UNICODE) ?: $controlNumber;

        $validationCode = strtoupper(substr(hash('sha256', $seed), 0, 24));
        $qrUrl = sprintf(
            'https://validacion.imprenta-sandbox.local/v/%s?ctrl=%s',
            $validationCode,
            rawurlencode($controlNumber),
        );

        return new DigitalPrinterResult(
            success: true,
            numeroControl: $controlNumber,
            codigoValidacion: $validationCode,
            urlQr: $qrUrl,
            httpStatus: 200,
            rawResponse: [
                'modo' => 'sandbox_local',
                'providencia' => 'SNAT/2024/000102',
                'numero_control' => $controlNumber,
                'codigo_validacion' => $validationCode,
                'url_qr' => $qrUrl,
            ],
            errorMessage: null,
        );
    }
}
