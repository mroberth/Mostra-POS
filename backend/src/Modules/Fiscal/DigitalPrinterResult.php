<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

/**
 * Respuesta inmutable del adaptador de Imprenta Digital autorizada (FIS-02).
 */
final readonly class DigitalPrinterResult
{
    /**
     * @param array<string, mixed>|null $rawResponse
     */
    public function __construct(
        public bool $success,
        public ?string $numeroControl,
        public ?string $codigoValidacion,
        public ?string $urlQr,
        public ?int $httpStatus,
        public ?array $rawResponse,
        public ?string $errorMessage,
    ) {}
}
