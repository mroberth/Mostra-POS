<?php

declare(strict_types=1);

namespace PosCore\Modules\CashRegister;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use Throwable;

final class CashRegisterService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly CashRegisterRepository $cashRepo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @return array<string, mixed>|null
     */
    public function getActiveSession(?int $terminalId, ?string $terminalCode): ?array
    {
        $resolvedTerminalId = $this->resolveTerminalId($terminalId, $terminalCode);
        return $this->cashRepo->findOpenSessionByTerminal($resolvedTerminalId);
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listSessions(?int $terminalId, int $limit = 30, ?string $terminalCode = null): array
    {
        $resolvedTerminalId = $terminalId;
        if (($resolvedTerminalId === null || $resolvedTerminalId <= 0) && $terminalCode !== null && trim($terminalCode) !== '') {
            $resolvedTerminalId = $this->resolveTerminalId(null, $terminalCode);
        }
        return $this->cashRepo->listSessions($resolvedTerminalId, $limit);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function openSession(array $payload, array $actor, string $ip): array
    {
        $terminalId = $this->resolveTerminalId(
            isset($payload['terminal_id']) && $payload['terminal_id'] !== '' ? (int) $payload['terminal_id'] : null,
            isset($payload['terminal_codigo']) ? (string) $payload['terminal_codigo'] : null,
        );

        $errors = [];
        $initialVes = self::parseNonNegativeMoney(
            $payload['efectivo_inicial_ves'] ?? '0.00',
            'efectivo_inicial_ves',
            'El efectivo inicial en Bs debe ser un monto valido mayor o igual a cero.',
            $errors,
        );
        $initialUsd = self::parseNonNegativeMoney(
            $payload['efectivo_inicial_usd'] ?? '0.00',
            'efectivo_inicial_usd',
            'El efectivo inicial en USD debe ser un monto valido mayor o igual a cero.',
            $errors,
        );

        if ($errors !== []) {
            throw new ValidationException('Revisa los montos iniciales de apertura.', $errors);
        }

        $this->pdo->beginTransaction();
        try {
            $existingOpen = $this->cashRepo->findOpenSessionByTerminal($terminalId, forUpdate: true);
            if ($existingOpen !== null) {
                throw new DomainException(
                    'Ya existe una sesion de caja abierta para esta terminal.',
                    409,
                    'CASH_SESSION_ALREADY_OPEN',
                    ['sesion_abierta_id' => $existingOpen['id']],
                );
            }

            $sessionId = $this->cashRepo->createSession(
                terminalId: $terminalId,
                openedBy: (int) $actor['id'],
                initialVes: $initialVes,
                initialUsd: $initialUsd,
            );
            $created = $this->cashRepo->findSessionById($sessionId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                terminalId: $terminalId,
                action: 'caja.abrir',
                entityType: 'sesiones_caja',
                entityId: $sessionId,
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
    public function addCashMovement(int $sessionId, array $payload, array $actor, string $ip): array
    {
        $session = $this->cashRepo->findSessionById($sessionId);
        if ($session === null) {
            throw new NotFoundException('Sesion de caja no encontrada.');
        }
        if ($session['estado'] !== 'abierta') {
            throw new DomainException(
                'No se pueden registrar movimientos en una caja cerrada.',
                409,
                'CASH_SESSION_CLOSED',
            );
        }

        $movementType = trim((string) ($payload['tipo_movimiento'] ?? ''));
        $currency = strtoupper(trim((string) ($payload['moneda'] ?? '')));
        $reason = trim((string) ($payload['motivo'] ?? ''));

        $errors = [];
        if (!in_array($movementType, ['ingreso_efectivo', 'egreso_efectivo'], true)) {
            $errors['tipo_movimiento'] = 'Selecciona ingreso_efectivo o egreso_efectivo.';
        }
        if (!in_array($currency, ['VES', 'USD'], true)) {
            $errors['moneda'] = 'Selecciona VES o USD.';
        }
        if ($reason === '' || mb_strlen($reason) > 200) {
            $errors['motivo'] = 'Indica el motivo del movimiento (maximo 200 caracteres).';
        }

        $amount = self::parseNonNegativeMoney(
            $payload['monto'] ?? '',
            'monto',
            'Ingresa un monto positivo valido.',
            $errors,
        );
        if (!isset($errors['monto']) && !Decimal::isPositive($amount, Decimal::MONEY_SCALE)) {
            $errors['monto'] = 'El monto del movimiento debe ser mayor a cero.';
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del movimiento de efectivo.', $errors);
        }

        $this->pdo->beginTransaction();
        try {
            $locked = $this->cashRepo->findSessionById($sessionId, forUpdate: true);
            if ($locked === null || $locked['estado'] !== 'abierta') {
                throw new DomainException('La sesion de caja ya fue cerrada.', 409, 'CASH_SESSION_CLOSED');
            }

            if ($movementType === 'egreso_efectivo') {
                $paymentRows = $this->cashRepo->getPaymentFlowBySession($sessionId);
                $movements = $this->cashRepo->listCashMovements($sessionId);
                $totals = self::computeSeparateCurrencyFlow(
                    initialVes: (string) $locked['efectivo_inicial_ves'],
                    initialUsd: (string) $locked['efectivo_inicial_usd'],
                    paymentRows: $paymentRows,
                    movements: $movements,
                );
                $available = $currency === 'USD'
                    ? $totals['usd']['efectivo_esperado']
                    : $totals['ves']['efectivo_esperado'];
                self::assertSufficientDrawerCash($available, $amount, $currency);
            }

            $movementId = $this->cashRepo->insertCashMovement(
                sessionId: $sessionId,
                movementType: $movementType,
                currency: $currency,
                amount: $amount,
                reason: $reason,
                userId: (int) $actor['id'],
            );

            $after = [
                'id' => $movementId,
                'sesion_caja_id' => $sessionId,
                'tipo_movimiento' => $movementType,
                'moneda' => $currency,
                'monto' => $amount,
                'motivo' => $reason,
            ];

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                terminalId: (int) $locked['terminal_id'],
                action: 'caja.movimiento',
                entityType: 'movimientos_caja',
                entityId: $movementId,
                before: null,
                after: $after,
                ipAddress: $ip,
            );

            $this->pdo->commit();
            return $this->getSessionFlow($sessionId);
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Calcula el flujo en vivo manteniendo VES y USD estrictamente separados.
     *
     * @return array<string, mixed>
     */
    public function getSessionFlow(int $sessionId): array
    {
        $session = $this->cashRepo->findSessionById($sessionId);
        if ($session === null) {
            throw new NotFoundException('Sesion de caja no encontrada.');
        }

        $paymentRows = $this->cashRepo->getPaymentFlowBySession($sessionId);
        $movements = $this->cashRepo->listCashMovements($sessionId);
        $salesSummary = $this->cashRepo->getSalesSummaryBySession($sessionId);

        $totals = self::computeSeparateCurrencyFlow(
            initialVes: (string) $session['efectivo_inicial_ves'],
            initialUsd: (string) $session['efectivo_inicial_usd'],
            paymentRows: $paymentRows,
            movements: $movements,
        );

        return [
            'sesion' => $session,
            'resumen_ventas' => $salesSummary,
            'flujo_por_metodo' => $paymentRows,
            'movimientos_efectivo' => $movements,
            'totales_ves' => $totals['ves'],
            'totales_usd' => $totals['usd'],
        ];
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function closeSession(int $sessionId, array $payload, array $actor, string $ip): array
    {
        $errors = [];
        $countedVes = self::parseNonNegativeMoney(
            $payload['efectivo_contado_ves'] ?? '',
            'efectivo_contado_ves',
            'Ingresa el efectivo contado en Bs (numero valido >= 0).',
            $errors,
        );
        $countedUsd = self::parseNonNegativeMoney(
            $payload['efectivo_contado_usd'] ?? '',
            'efectivo_contado_usd',
            'Ingresa el efectivo contado en USD (numero valido >= 0).',
            $errors,
        );
        $notesRaw = trim((string) ($payload['notas_cierre'] ?? ''));
        $notes = $notesRaw !== '' ? $notesRaw : null;
        if ($notes !== null && mb_strlen($notes) > 500) {
            $errors['notas_cierre'] = 'Las notas de cierre no pueden superar 500 caracteres.';
        }

        if ($errors !== []) {
            throw new ValidationException('Revisa los montos de cierre de caja.', $errors);
        }

        $activeRate = $this->rateRepo->getActiveRate('USD');
        if ($activeRate === null || !Decimal::isPositive((string) $activeRate['tasa_ves'], Decimal::RATE_SCALE)) {
            throw new DomainException(
                'Configura una tasa BCV vigente antes de cerrar la caja.',
                409,
                'MISSING_EXCHANGE_RATE',
            );
        }
        $closingRate = (string) $activeRate['tasa_ves'];

        $this->pdo->beginTransaction();
        try {
            $locked = $this->cashRepo->findSessionById($sessionId, forUpdate: true);
            if ($locked === null) {
                throw new NotFoundException('Sesion de caja no encontrada.');
            }
            if ($locked['estado'] !== 'abierta') {
                throw new DomainException('Esta sesion de caja ya fue cerrada.', 409, 'CASH_SESSION_CLOSED');
            }

            $paymentRows = $this->cashRepo->getPaymentFlowBySession($sessionId);
            $movements = $this->cashRepo->listCashMovements($sessionId);
            $totals = self::computeSeparateCurrencyFlow(
                initialVes: (string) $locked['efectivo_inicial_ves'],
                initialUsd: (string) $locked['efectivo_inicial_usd'],
                paymentRows: $paymentRows,
                movements: $movements,
            );

            $expectedVes = $totals['ves']['efectivo_esperado'];
            $expectedUsd = $totals['usd']['efectivo_esperado'];
            $diffVes = Decimal::sub($countedVes, $expectedVes, Decimal::MONEY_SCALE);
            $diffUsd = Decimal::sub($countedUsd, $expectedUsd, Decimal::MONEY_SCALE);

            self::assertDiscrepancyNote($diffVes, $diffUsd, $notes);

            $this->cashRepo->closeSession(
                sessionId: $sessionId,
                closedBy: (int) $actor['id'],
                closingRateBcv: $closingRate,
                expectedVes: $expectedVes,
                countedVes: $countedVes,
                expectedUsd: $expectedUsd,
                countedUsd: $countedUsd,
                notes: $notes,
            );

            $closed = $this->cashRepo->findSessionById($sessionId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                terminalId: (int) $locked['terminal_id'],
                action: 'caja.cerrar',
                entityType: 'sesiones_caja',
                entityId: $sessionId,
                before: $locked,
                after: $closed,
                ipAddress: $ip,
            );

            $this->pdo->commit();

            $flow = $this->getSessionFlow($sessionId);
            $flow['diferencia_ves'] = $diffVes;
            $flow['diferencia_usd'] = $diffUsd;

            return $flow;
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Nucleo puro (testeable sin BD) que cuadra efectivo esperado VES y USD sin mezclar monedas.
     *
     * @param list<array{moneda: string, metodo_pago: string, total_entradas: string, total_salidas: string, monto_neto: string}> $paymentRows
     * @param list<array<string, mixed>> $movements
     * @return array{
     *   ves: array{efectivo_inicial: string, ventas_efectivo_entradas: string, ventas_efectivo_salidas: string, ventas_efectivo_neto: string, ingresos_manuales: string, egresos_manuales: string, efectivo_esperado: string, otros_metodos_neto: string, total_neto_moneda: string},
     *   usd: array{efectivo_inicial: string, ventas_efectivo_entradas: string, ventas_efectivo_salidas: string, ventas_efectivo_neto: string, ingresos_manuales: string, egresos_manuales: string, efectivo_esperado: string, otros_metodos_neto: string, total_neto_moneda: string}
     * }
     */
    public static function computeSeparateCurrencyFlow(
        string $initialVes,
        string $initialUsd,
        array $paymentRows,
        array $movements,
    ): array {
        $acc = [
            'VES' => [
                'efectivo_inicial' => Decimal::roundHalfUp($initialVes, Decimal::MONEY_SCALE),
                'ventas_efectivo_entradas' => '0.00',
                'ventas_efectivo_salidas' => '0.00',
                'ventas_efectivo_neto' => '0.00',
                'ingresos_manuales' => '0.00',
                'egresos_manuales' => '0.00',
                'otros_metodos_neto' => '0.00',
                'total_neto_moneda' => '0.00',
            ],
            'USD' => [
                'efectivo_inicial' => Decimal::roundHalfUp($initialUsd, Decimal::MONEY_SCALE),
                'ventas_efectivo_entradas' => '0.00',
                'ventas_efectivo_salidas' => '0.00',
                'ventas_efectivo_neto' => '0.00',
                'ingresos_manuales' => '0.00',
                'egresos_manuales' => '0.00',
                'otros_metodos_neto' => '0.00',
                'total_neto_moneda' => '0.00',
            ],
        ];

        foreach ($paymentRows as $row) {
            $currency = strtoupper($row['moneda']);
            if (!isset($acc[$currency])) {
                continue;
            }
            $method = $row['metodo_pago'];
            $in = Decimal::roundHalfUp($row['total_entradas'], Decimal::MONEY_SCALE);
            $out = Decimal::roundHalfUp($row['total_salidas'], Decimal::MONEY_SCALE);
            $net = Decimal::roundHalfUp($row['monto_neto'], Decimal::MONEY_SCALE);

            $acc[$currency]['total_neto_moneda'] = Decimal::add($acc[$currency]['total_neto_moneda'], $net, Decimal::MONEY_SCALE);

            if ($method === 'efectivo_ves' || $method === 'efectivo_usd') {
                $acc[$currency]['ventas_efectivo_entradas'] = Decimal::add($acc[$currency]['ventas_efectivo_entradas'], $in, Decimal::MONEY_SCALE);
                $acc[$currency]['ventas_efectivo_salidas'] = Decimal::add($acc[$currency]['ventas_efectivo_salidas'], $out, Decimal::MONEY_SCALE);
                $acc[$currency]['ventas_efectivo_neto'] = Decimal::add($acc[$currency]['ventas_efectivo_neto'], $net, Decimal::MONEY_SCALE);
            } else {
                $acc[$currency]['otros_metodos_neto'] = Decimal::add($acc[$currency]['otros_metodos_neto'], $net, Decimal::MONEY_SCALE);
            }
        }

        foreach ($movements as $mov) {
            $currency = strtoupper((string) ($mov['moneda'] ?? ''));
            if (!isset($acc[$currency])) {
                continue;
            }
            $amount = Decimal::roundHalfUp((string) ($mov['monto'] ?? '0.00'), Decimal::MONEY_SCALE);
            if (($mov['tipo_movimiento'] ?? '') === 'ingreso_efectivo') {
                $acc[$currency]['ingresos_manuales'] = Decimal::add($acc[$currency]['ingresos_manuales'], $amount, Decimal::MONEY_SCALE);
            } elseif (($mov['tipo_movimiento'] ?? '') === 'egreso_efectivo') {
                $acc[$currency]['egresos_manuales'] = Decimal::add($acc[$currency]['egresos_manuales'], $amount, Decimal::MONEY_SCALE);
            }
        }

        foreach (['VES', 'USD'] as $cur) {
            $expected = Decimal::add($acc[$cur]['efectivo_inicial'], $acc[$cur]['ventas_efectivo_neto'], Decimal::MONEY_SCALE);
            $expected = Decimal::add($expected, $acc[$cur]['ingresos_manuales'], Decimal::MONEY_SCALE);
            $expected = Decimal::sub($expected, $acc[$cur]['egresos_manuales'], Decimal::MONEY_SCALE);
            $acc[$cur]['efectivo_esperado'] = $expected;
        }

        return [
            'ves' => $acc['VES'],
            'usd' => $acc['USD'],
        ];
    }

    private function resolveTerminalId(?int $terminalId, ?string $terminalCode): int
    {
        if ($terminalId !== null && $terminalId > 0) {
            $terminal = $this->cashRepo->findTerminalById($terminalId);
            if ($terminal === null || !$terminal['activo']) {
                throw new NotFoundException('Terminal de caja no encontrada o inactiva.');
            }
            return (int) $terminal['id'];
        }

        $code = trim((string) ($terminalCode ?? 'CAJA-01'));
        if ($code === '') {
            $code = 'CAJA-01';
        }
        $terminal = $this->cashRepo->findTerminalByCode($code);
        if ($terminal === null || !$terminal['activo']) {
            throw new NotFoundException(sprintf('Terminal "%s" no encontrada o inactiva.', $code));
        }

        return (int) $terminal['id'];
    }

    public static function assertSufficientDrawerCash(
        string $availableCash,
        string $withdrawAmount,
        string $currency,
    ): void {
        if (Decimal::compare($withdrawAmount, $availableCash, Decimal::MONEY_SCALE) > 0) {
            $label = $currency === 'USD' ? '$' . $availableCash : 'Bs. ' . $availableCash;
            throw new DomainException(
                sprintf('Saldo insuficiente en caja para egreso en %s (disponible: %s).', $currency, $label),
                409,
                'INSUFFICIENT_CASH_DRAWER',
                [
                    'moneda' => $currency,
                    'disponible' => $availableCash,
                    'solicitado' => $withdrawAmount,
                ],
            );
        }
    }

    public static function assertDiscrepancyNote(
        string $diffVes,
        string $diffUsd,
        ?string $notes,
    ): void {
        $hasVariance = !Decimal::isZero($diffVes, Decimal::MONEY_SCALE)
            || !Decimal::isZero($diffUsd, Decimal::MONEY_SCALE);
        if ($hasVariance && ($notes === null || trim($notes) === '')) {
            throw new ValidationException(
                'Hay una diferencia de arqueo; explica el motivo en las notas de cierre.',
                [
                    'notas_cierre' => 'Indica el motivo del sobrante o faltante antes de cerrar la caja.',
                ],
            );
        }
    }

    public const MAX_DECIMAL_14_2 = '999999999999.99';

    /**
     * @param array<string, string> $errors
     */
    public static function parseNonNegativeMoney(
        mixed $raw,
        string $field,
        string $message,
        array &$errors,
    ): string {
        $trimmed = trim((string) $raw);
        if ($trimmed === '') {
            $errors[$field] = $message;
            return '0.00';
        }

        // Rechazar separadores de miles ambiguos (ej. "1.500,00" o "1,500.00")
        if (
            (str_contains($trimmed, '.') && str_contains($trimmed, ','))
            || substr_count($trimmed, '.') > 1
            || substr_count($trimmed, ',') > 1
        ) {
            $errors[$field] = 'Usa un solo punto o coma decimal, sin separador de miles (ej. 1500.00).';
            return '0.00';
        }

        $str = str_replace(',', '.', $trimmed);

        try {
            Decimal::validateDecimal($str);

            if (str_contains($str, '.')) {
                $parts = explode('.', $str, 2);
                if (strlen($parts[1]) > Decimal::MONEY_SCALE) {
                    $errors[$field] = 'Ingresa máximo 2 decimales (ej. 10.50).';
                    return '0.00';
                }
            }

            if (Decimal::isNegative($str, Decimal::MONEY_SCALE)) {
                $errors[$field] = $message;
                return '0.00';
            }

            $normalized = Decimal::roundHalfUp($str, Decimal::MONEY_SCALE);
            if (Decimal::compare($normalized, self::MAX_DECIMAL_14_2, Decimal::MONEY_SCALE) > 0) {
                $errors[$field] = 'El monto supera el límite máximo permitido.';
                return '0.00';
            }

            return $normalized;
        } catch (InvalidArgumentException) {
            $errors[$field] = $message;
            return '0.00';
        }
    }
}
