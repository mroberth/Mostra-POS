<?php

declare(strict_types=1);

namespace PosCore\Modules\System;

use DateTimeImmutable;
use DateTimeInterface;
use PosCore\Core\Exceptions\AuthException;
use PosCore\Core\Money\Decimal;

final class SystemPulseService
{
    public function __construct(
        private readonly SystemPulseRepository $repository,
    ) {}

    /**
     * Genera el pulso ultraligero del servidor LAN respetando RBAC estricto:
     * - Sin sesion (Login): solo estado en linea, hora servidor y tasa BCV publica.
     * - Rol soporte: rechazado (403) por aislamiento estricto del modulo comercial.
     * - Rol cajero: marcas de agua operativas + tasa BCV + cajas abiertas (sin totales administrativos).
     * - Rol admin: todo lo anterior + resumen_hoy (ventas del dia y alertas de inventario).
     *
     * @param array<string, mixed>|null $actor
     * @return array<string, mixed>
     */
    public function getPulse(?array $actor, ?DateTimeImmutable $now = null): array
    {
        $clock = $now ?? new DateTimeImmutable('now');
        $today = $clock->format('Y-m-d');
        $dayStart = $today . ' 00:00:00';
        $nextDayStart = $clock->modify('+1 day')->format('Y-m-d') . ' 00:00:00';

        $roleCode = $actor !== null ? (string) ($actor['rol_codigo'] ?? '') : '';
        if ($roleCode === 'soporte') {
            throw AuthException::forbidden(
                'El rol soporte esta aislado y no puede consultar el pulso comercial.',
            );
        }

        $activeRate = $this->repository->findActiveUsdRate($today);
        $settingsSnap = $this->repository->getSettingsPulseSnapshot();

        $ratePayload = null;
        $rateStale = false;
        if ($activeRate !== null) {
            $hoursSinceUpdate = $this->computeHoursSince($activeRate['creado_en'], $clock);
            $rateStale = $hoursSinceUpdate >= $settingsSnap['umbral_alerta_horas'];
            $ratePayload = [
                'id' => $activeRate['id'],
                'codigo_moneda' => $activeRate['codigo_moneda'],
                'tasa_ves' => Decimal::roundHalfUp($activeRate['tasa_ves'], Decimal::RATE_SCALE),
                'origen' => $activeRate['origen'],
                'fecha_vigencia' => $activeRate['fecha_vigencia'],
                'horas_sin_actualizar' => $hoursSinceUpdate,
                'esta_vencida' => $rateStale,
            ];
        }

        // Respuesta minima publica para la pantalla Login (sin exponer datos operativos ni ventas)
        if ($actor === null) {
            return [
                'servidor_en_linea' => true,
                'autenticado' => false,
                'servidor_hora' => $clock->format(DateTimeInterface::ATOM),
                'tasa_bcv' => $ratePayload,
                'hash_pulso' => substr(sha1(json_encode([
                    'rate_id' => $ratePayload['id'] ?? null,
                    'rate_ves' => $ratePayload['tasa_ves'] ?? null,
                ], JSON_THROW_ON_ERROR)), 0, 16),
                'versiones' => null,
                'cajas_abiertas' => [],
                'resumen_hoy' => null,
            ];
        }

        $taxes = $this->repository->getTaxesFingerprintRows();
        $taxesHash = substr(sha1(json_encode([
            'impuestos' => $taxes,
            'igtf_habilitado' => $settingsSnap['igtf_habilitado'],
            'tasa_igtf' => $settingsSnap['tasa_igtf'],
        ], JSON_THROW_ON_ERROR)), 0, 16);

        $watermarks = $this->repository->getOperationalWatermarks();
        $openSessions = $this->repository->listOpenCashSessionsSummary();

        $versions = [
            'tasa_bcv_id' => $ratePayload['id'] ?? null,
            'tasa_bcv_ves' => $ratePayload['tasa_ves'] ?? null,
            'tasa_bcv_fecha' => $ratePayload['fecha_vigencia'] ?? null,
            'tasa_bcv_vencida' => $rateStale,
            'configuracion_actualizada_en' => $settingsSnap['ultima_actualizacion'],
            'impuestos_hash' => $taxesHash,
            'ultima_venta_id' => $watermarks['ultima_venta_id'],
            'ultimo_movimiento_inventario_id' => $watermarks['ultimo_movimiento_inventario_id'],
            'ultima_sesion_caja_id' => $watermarks['ultima_sesion_caja_id'],
            'sesiones_abiertas' => count($openSessions),
        ];

        $isAdmin = $roleCode === 'admin';
        $todaySummary = null;
        if ($isAdmin) {
            $rawSummary = $this->repository->getAdminTodaySummary($dayStart, $nextDayStart);
            $todaySummary = [
                'ventas_cantidad' => $rawSummary['ventas_cantidad'],
                'ventas_total_usd' => Decimal::roundHalfUp($rawSummary['ventas_total_usd'], Decimal::MONEY_SCALE),
                'ventas_total_ves' => Decimal::roundHalfUp($rawSummary['ventas_total_ves'], Decimal::MONEY_SCALE),
                'productos_por_agotarse' => $rawSummary['productos_por_agotarse'],
                'productos_sin_existencia' => $rawSummary['productos_sin_existencia'],
                'creditos_pendientes_cantidad' => $rawSummary['creditos_pendientes_cantidad'],
            ];
        }

        $pulseDigestSource = [
            'v' => $versions,
            'c' => array_map(
                static fn(array $s): array => [$s['sesion_id'], $s['ventas_turno']],
                $openSessions,
            ),
            'r' => $todaySummary,
        ];

        return [
            'servidor_en_linea' => true,
            'autenticado' => true,
            'servidor_hora' => $clock->format(DateTimeInterface::ATOM),
            'tasa_bcv' => $ratePayload,
            'hash_pulso' => substr(sha1(json_encode($pulseDigestSource, JSON_THROW_ON_ERROR)), 0, 16),
            'versiones' => $versions,
            'cajas_abiertas' => $openSessions,
            'resumen_hoy' => $todaySummary,
        ];
    }

    private function computeHoursSince(string $createdAt, DateTimeImmutable $now): int
    {
        try {
            $created = new DateTimeImmutable($createdAt);
        } catch (\Throwable) {
            return 0;
        }

        $diffSeconds = max(0, $now->getTimestamp() - $created->getTimestamp());
        return (int) floor($diffSeconds / 3600);
    }
}
