<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

use PosCore\Core\Config\Env;

/**
 * Adaptador HTTP/JSON generico para Imprenta Digital autorizada (SNAT/2024/000102 + SNAT/2026/00093).
 * Lee el secreto FISCAL_PRINTER_API_KEY unicamente desde variables de entorno (nunca desde MariaDB).
 */
final class HttpDigitalPrinterAdapter implements DigitalPrinterAdapterInterface
{
    public function __construct(
        private readonly string $baseUrl,
        private readonly int $timeoutSeconds = 8,
    ) {}

    public function getProviderCode(): string
    {
        return 'http_generico';
    }

    public function assignAndTransmit(array $canonicalPayload): DigitalPrinterResult
    {
        $url = rtrim(trim($this->baseUrl), '/');
        if ($url === '' || !str_starts_with(strtolower($url), 'https://')) {
            return new DigitalPrinterResult(
                success: false,
                numeroControl: null,
                codigoValidacion: null,
                urlQr: null,
                httpStatus: null,
                rawResponse: null,
                errorMessage: 'Configura una URL HTTPS valida para la Imprenta Digital antes de transmitir.',
            );
        }

        if (!function_exists('curl_init')) {
            return new DigitalPrinterResult(
                success: false,
                numeroControl: null,
                codigoValidacion: null,
                urlQr: null,
                httpStatus: null,
                rawResponse: null,
                errorMessage: 'La extension PHP cURL es requerida para transmitir a Imprenta Digital.',
            );
        }

        $apiKey = Env::get('FISCAL_PRINTER_API_KEY', '') ?? '';
        $headers = [
            'Content-Type: application/json',
            'Accept: application/json',
        ];
        if ($apiKey !== '') {
            $headers[] = 'Authorization: Bearer ' . $apiKey;
        }

        $endpoint = $url . '/documentos/emitir';
        $ch = curl_init($endpoint);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => $this->timeoutSeconds,
            CURLOPT_CONNECTTIMEOUT => 4,
            CURLOPT_HTTPHEADER => $headers,
            CURLOPT_POSTFIELDS => json_encode($canonicalPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
        ]);

        $raw = curl_exec($ch);
        $httpCode = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $curlError = curl_error($ch);
        curl_close($ch);

        if ($raw === false || $curlError !== '') {
            return new DigitalPrinterResult(
                success: false,
                numeroControl: null,
                codigoValidacion: null,
                urlQr: null,
                httpStatus: $httpCode > 0 ? $httpCode : null,
                rawResponse: null,
                errorMessage: 'Error de red conectando con Imprenta Digital: ' . ($curlError ?: 'sin respuesta'),
            );
        }

        $decoded = json_decode((string) $raw, true);
        if (!is_array($decoded) || $httpCode < 200 || $httpCode >= 300) {
            return new DigitalPrinterResult(
                success: false,
                numeroControl: null,
                codigoValidacion: null,
                urlQr: null,
                httpStatus: $httpCode,
                rawResponse: is_array($decoded) ? $decoded : ['raw' => mb_substr((string) $raw, 0, 500)],
                errorMessage: is_array($decoded) && isset($decoded['message'])
                    ? (string) $decoded['message']
                    : sprintf('Imprenta Digital respondio HTTP %d.', $httpCode),
            );
        }

        $control = trim((string) ($decoded['numero_control'] ?? ''));
        if ($control === '') {
            return new DigitalPrinterResult(
                success: false,
                numeroControl: null,
                codigoValidacion: null,
                urlQr: null,
                httpStatus: $httpCode,
                rawResponse: $decoded,
                errorMessage: 'La Imprenta Digital no devolvio numero_control.',
            );
        }

        return new DigitalPrinterResult(
            success: true,
            numeroControl: $control,
            codigoValidacion: isset($decoded['codigo_validacion']) ? (string) $decoded['codigo_validacion'] : null,
            urlQr: isset($decoded['url_qr']) ? (string) $decoded['url_qr'] : null,
            httpStatus: $httpCode,
            rawResponse: $decoded,
            errorMessage: null,
        );
    }
}
