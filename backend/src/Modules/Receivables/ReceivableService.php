<?php

declare(strict_types=1);

namespace PosCore\Modules\Receivables;

use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Money\Decimal;
use PosCore\Modules\ExchangeRates\ExchangeRateRepository;
use Throwable;

final class ReceivableService
{
    public const array ALLOWED_METHODS = [
        'efectivo_ves', 'efectivo_usd', 'debito', 'credito', 'pago_movil', 'biopago', 'zelle',
    ];

    public function __construct(
        private readonly PDO $pdo,
        private readonly ReceivableRepository $repo,
        private readonly ExchangeRateRepository $rateRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @param array<string, mixed> $query
     * @return list<array<string, mixed>>
     */
    public function list(array $query): array
    {
        $customerId = isset($query['cliente_id']) && $query['cliente_id'] !== '' ? (int) $query['cliente_id'] : null;
        $status = isset($query['estado']) && $query['estado'] !== '' ? (string) $query['estado'] : null;
        $limit = (int) ($query['limite'] ?? 60);
        return $this->repo->listReceivables($customerId, $status, $limit);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function create(array $payload, array $actor, string $ip): array
    {
        $customerId = (int) ($payload['cliente_id'] ?? 0);
        $amountRaw = str_replace(',', '.', trim((string) ($payload['monto_usd'] ?? '')));
        $dueDate = trim((string) ($payload['fecha_vencimiento'] ?? ''));
        $concept = trim((string) ($payload['concepto'] ?? ''));
        $saleId = isset($payload['venta_id']) && $payload['venta_id'] !== '' ? (int) $payload['venta_id'] : null;

        if ($customerId <= 0) {
            throw new ValidationException('Selecciona un cliente valido.');
        }
        $customer = $this->repo->findCustomerCreditInfo($customerId);
        if ($customer === null || !(bool) $customer['activo']) {
            throw new NotFoundException('Cliente no encontrado o inactivo.');
        }

        if ($amountRaw === '' || preg_match('/^\d+(\.\d{1,2})?$/', $amountRaw) !== 1 || !Decimal::isPositive($amountRaw, 2)) {
            throw new ValidationException('Ingresa un monto en USD mayor a 0.');
        }
        $amountUsd = Decimal::roundHalfUp($amountRaw, Decimal::MONEY_SCALE);

        if ($dueDate === '' || preg_match('/^\d{4}-\d{2}-\d{2}$/', $dueDate) !== 1) {
            $days = max(1, (int) ($customer['dias_credito'] ?? 15));
            $dueDate = (new \DateTimeImmutable("+{$days} days"))->format('Y-m-d');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('No hay una tasa BCV vigente configurada.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $bcvRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);

        $limitUsd = (string) ($customer['limite_credito_usd'] ?? '0.00');
        $openBalanceUsd = $this->repo->getCustomerOpenBalanceUsd($customerId);
        if (Decimal::isPositive($limitUsd, 2)) {
            $projected = Decimal::add($openBalanceUsd, $amountUsd, Decimal::MONEY_SCALE);
            if (Decimal::greaterThan($projected, $limitUsd, Decimal::MONEY_SCALE)) {
                throw new DomainException(
                    sprintf(
                        'Supera el limite de credito del cliente ($%s). Saldo abierto actual: $%s.',
                        $limitUsd,
                        $openBalanceUsd,
                    ),
                    422,
                    'CREDIT_LIMIT_EXCEEDED',
                );
            }
        }

        $this->pdo->beginTransaction();
        try {
            $number = $this->repo->nextNumber('cuentas_por_cobrar', 'numero_cuenta', 'CXC');
            $id = $this->repo->insertReceivable([
                'numero_cuenta' => $number,
                'cliente_id' => $customerId,
                'venta_id' => $saleId,
                'usuario_id' => (int) $actor['id'],
                'tasa_bcv_origen' => $bcvRate,
                'monto_usd' => $amountUsd,
                'fecha_emision' => (new \DateTimeImmutable('today'))->format('Y-m-d'),
                'fecha_vencimiento' => $dueDate,
                'concepto' => $concept !== '' ? mb_substr($concept, 0, 255) : null,
            ]);
            $created = $this->repo->findById($id);
            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'cxc.crear',
                entityType: 'cuentas_por_cobrar',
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
     * Registra un abono parcial o total en VES o USD convirtiendo a tasa BCV vigente del dia del pago.
     *
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function registerPayment(int $receivableId, array $payload, array $actor, string $ip): array
    {
        $method = strtolower(trim((string) ($payload['metodo_pago'] ?? 'efectivo_ves')));
        $currency = strtoupper(trim((string) ($payload['moneda'] ?? 'VES')));
        $amountRaw = str_replace(',', '.', trim((string) ($payload['monto'] ?? '')));
        $reference = trim((string) ($payload['referencia'] ?? ''));
        $bankCode = trim((string) ($payload['banco_codigo'] ?? ''));
        $notes = trim((string) ($payload['notas'] ?? ''));
        $cashSessionId = isset($payload['sesion_caja_id']) && $payload['sesion_caja_id'] !== ''
            ? (int) $payload['sesion_caja_id']
            : null;

        if (!in_array($method, self::ALLOWED_METHODS, true)) {
            throw new ValidationException('Metodo de pago invalido.');
        }
        if (!in_array($currency, ['USD', 'VES'], true)) {
            throw new ValidationException('Moneda invalida (usa USD o VES).');
        }
        if ($amountRaw === '' || preg_match('/^\d+(\.\d{1,2})?$/', $amountRaw) !== 1 || !Decimal::isPositive($amountRaw, 2)) {
            throw new ValidationException('Ingresa un monto de abono mayor a 0.');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('No hay tasa BCV vigente para convertir el abono.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $bcvRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);
        $converted = ReceivableCalculator::convertPaymentAmount($amountRaw, $currency, $bcvRate);

        $this->pdo->beginTransaction();
        try {
            $receivable = $this->repo->findById($receivableId, forUpdate: true);
            if ($receivable === null) {
                throw new NotFoundException('Cuenta por cobrar no encontrada.');
            }
            if (!in_array((string) $receivable['estado'], ['pendiente', 'parcial'], true)) {
                throw new DomainException('Esta cuenta por cobrar no acepta mas abonos.', 409, 'RECEIVABLE_CLOSED');
            }

            $currentBalance = (string) $receivable['saldo_pendiente_usd'];
            if (Decimal::greaterThan($converted['monto_usd'], $currentBalance, Decimal::MONEY_SCALE)) {
                throw new DomainException(
                    sprintf('El abono ($%s) supera el saldo pendiente ($%s).', $converted['monto_usd'], $currentBalance),
                    422,
                    'PAYMENT_EXCEEDS_BALANCE',
                );
            }

            $result = ReceivableCalculator::applyPaymentToBalance($currentBalance, $converted['monto_usd']);
            $receiptNo = $this->repo->nextNumber('abonos_cuentas_por_cobrar', 'numero_recibo', 'ABO');

            $paymentId = $this->repo->insertPayment([
                'numero_recibo' => $receiptNo,
                'cuenta_por_cobrar_id' => $receivableId,
                'sesion_caja_id' => $cashSessionId,
                'usuario_id' => (int) $actor['id'],
                'metodo_pago' => $method,
                'moneda' => $currency,
                'monto' => Decimal::roundHalfUp($amountRaw, Decimal::MONEY_SCALE),
                'tasa_bcv' => $bcvRate,
                'monto_equivalente_usd' => $converted['monto_usd'],
                'monto_equivalente_ves' => $converted['monto_ves'],
                'referencia' => $reference !== '' ? mb_substr($reference, 0, 100) : null,
                'banco_codigo' => $bankCode !== '' ? mb_substr($bankCode, 0, 10) : null,
                'notas' => $notes !== '' ? mb_substr($notes, 0, 255) : null,
            ]);

            $this->repo->updateReceivableBalance($receivableId, $result['nuevo_saldo_usd'], $result['estado']);
            $updated = $this->repo->findById($receivableId);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'cxc.abono',
                entityType: 'cuentas_por_cobrar',
                entityId: $receivableId,
                before: ['saldo_pendiente_usd' => $currentBalance, 'estado' => $receivable['estado']],
                after: ['numero_recibo' => $receiptNo, 'abono_usd' => $converted['monto_usd'], 'nuevo_saldo_usd' => $result['nuevo_saldo_usd']],
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return [
                'recibo' => [
                    'id' => $paymentId,
                    'numero_recibo' => $receiptNo,
                    'numero_cuenta' => (string) $receivable['numero_cuenta'],
                    'cliente_nombre' => (string) $receivable['cliente_nombre'],
                    'cliente_documento' => (string) $receivable['cliente_documento'],
                    'metodo_pago' => $method,
                    'moneda' => $currency,
                    'monto' => Decimal::roundHalfUp($amountRaw, Decimal::MONEY_SCALE),
                    'tasa_bcv' => $bcvRate,
                    'monto_equivalente_usd' => $converted['monto_usd'],
                    'monto_equivalente_ves' => $converted['monto_ves'],
                    'saldo_anterior_usd' => $currentBalance,
                    'saldo_restante_usd' => $result['nuevo_saldo_usd'],
                ],
                'cuenta' => $updated,
            ];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }

    /**
     * Estado de cuenta consolidado del cliente en USD (indexado) con equivalente en Bs a tasa BCV vigente.
     *
     * @return array<string, mixed>
     */
    public function getCustomerStatement(int $customerId): array
    {
        $customer = $this->repo->findCustomerCreditInfo($customerId);
        if ($customer === null) {
            throw new NotFoundException('Cliente no encontrado.');
        }

        $receivables = $this->repo->listReceivables($customerId, null, 200);
        $payments = $this->repo->listPaymentsByCustomer($customerId);
        $openBalanceUsd = $this->repo->getCustomerOpenBalanceUsd($customerId);
        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        $bcvRate = $activeRateRow !== null ? (string) $activeRateRow['tasa_ves'] : null;

        return [
            'cliente' => $customer,
            'tasa_bcv_vigente' => $bcvRate,
            'saldo_pendiente_usd' => $openBalanceUsd,
            'saldo_pendiente_ves' => $bcvRate !== null
                ? Decimal::toVes($openBalanceUsd, $bcvRate, Decimal::MONEY_SCALE)
                : null,
            'cuentas' => $receivables,
            'abonos' => $payments,
        ];
    }

    /**
     * @return list<array<string, mixed>>
     */
    public function listRetentions(?string $type = null): array
    {
        return $this->repo->listRetentions($type);
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function createRetention(array $payload, array $actor, string $ip): array
    {
        $voucher = strtoupper(trim((string) ($payload['numero_comprobante'] ?? '')));
        $type = strtolower(trim((string) ($payload['tipo'] ?? 'iva')));
        $percentRaw = str_replace(',', '.', trim((string) ($payload['porcentaje'] ?? ($type === 'iva' ? '75.00' : '2.00'))));
        $baseRaw = str_replace(',', '.', trim((string) ($payload['base_imponible_usd'] ?? '')));
        $customerId = (int) ($payload['cliente_id'] ?? 0);
        $saleId = isset($payload['venta_id']) && $payload['venta_id'] !== '' ? (int) $payload['venta_id'] : null;
        $date = trim((string) ($payload['fecha_comprobante'] ?? (new \DateTimeImmutable('today'))->format('Y-m-d')));
        $invoiceRef = trim((string) ($payload['numero_factura_afectada'] ?? ''));
        $notes = trim((string) ($payload['notas'] ?? ''));

        if ($voucher === '' || mb_strlen($voucher) > 40) {
            throw new ValidationException('El numero de comprobante es obligatorio (maximo 40 caracteres).');
        }
        if (!in_array($type, ['iva', 'islr'], true)) {
            throw new ValidationException('Tipo de retencion invalido (usa iva o islr).');
        }
        if ($customerId <= 0 || $this->repo->findCustomerCreditInfo($customerId) === null) {
            throw new NotFoundException('Cliente no encontrado.');
        }
        if ($percentRaw === '' || preg_match('/^\d+(\.\d{1,2})?$/', $percentRaw) !== 1 || !Decimal::isPositive($percentRaw, 2) || Decimal::greaterThan($percentRaw, '100.00', 2)) {
            throw new ValidationException('El porcentaje de retencion debe estar entre 0.01 y 100.00.');
        }
        if ($baseRaw === '' || preg_match('/^\d+(\.\d{1,2})?$/', $baseRaw) !== 1 || !Decimal::isPositive($baseRaw, 2)) {
            throw new ValidationException('Ingresa una base imponible en USD mayor a 0.');
        }

        $activeRateRow = $this->rateRepo->getActiveRate('USD');
        if ($activeRateRow === null) {
            throw new DomainException('No hay tasa BCV vigente para registrar la retencion.', 422, 'MISSING_EXCHANGE_RATE');
        }
        $bcvRate = Decimal::roundHalfUp((string) $activeRateRow['tasa_ves'], Decimal::RATE_SCALE);
        $baseUsd = Decimal::roundHalfUp($baseRaw, Decimal::MONEY_SCALE);
        $percent = Decimal::roundHalfUp($percentRaw, 2);
        $calc = ReceivableCalculator::calculateRetention($baseUsd, $percent, $bcvRate);

        $this->pdo->beginTransaction();
        try {
            $id = $this->repo->insertRetention([
                'numero_comprobante' => $voucher,
                'tipo' => $type,
                'porcentaje' => $percent,
                'venta_id' => $saleId,
                'cliente_id' => $customerId,
                'usuario_id' => (int) $actor['id'],
                'tasa_bcv' => $bcvRate,
                'base_imponible_usd' => $baseUsd,
                'monto_retenido_usd' => $calc['monto_retenido_usd'],
                'monto_retenido_ves' => $calc['monto_retenido_ves'],
                'fecha_comprobante' => $date,
                'numero_factura_afectada' => $invoiceRef !== '' ? mb_substr($invoiceRef, 0, 60) : null,
                'notas' => $notes !== '' ? mb_substr($notes, 0, 255) : null,
            ]);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'retencion.crear',
                entityType: 'retenciones_recibidas',
                entityId: $id,
                before: null,
                after: [
                    'numero_comprobante' => $voucher,
                    'tipo' => $type,
                    'porcentaje' => $percent,
                    'monto_retenido_usd' => $calc['monto_retenido_usd'],
                ],
                ipAddress: $ip,
            );
            $this->pdo->commit();

            return [
                'id' => $id,
                'numero_comprobante' => $voucher,
                'tipo' => $type,
                'porcentaje' => $percent,
                'tasa_bcv' => $bcvRate,
                'base_imponible_usd' => $baseUsd,
                'monto_retenido_usd' => $calc['monto_retenido_usd'],
                'monto_retenido_ves' => $calc['monto_retenido_ves'],
                'fecha_comprobante' => $date,
            ];
        } catch (Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
