<?php

declare(strict_types=1);

namespace PosCore\Modules\Fiscal;

/**
 * Contrato desacoplado (Adapter Pattern) para Imprenta Digital autorizada por SENIAT
 * bajo Providencias SNAT/2024/000102 y SNAT/2026/00093 (FIS-02).
 */
interface DigitalPrinterAdapterInterface
{
    public function getProviderCode(): string;

    /**
     * Envia el documento canonico para asignacion de numero de control, validacion y QR.
     *
     * @param array<string, mixed> $canonicalPayload
     */
    public function assignAndTransmit(array $canonicalPayload): DigitalPrinterResult;
}
