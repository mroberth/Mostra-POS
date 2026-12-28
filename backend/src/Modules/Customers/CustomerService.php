<?php

declare(strict_types=1);

namespace PosCore\Modules\Customers;

use InvalidArgumentException;
use PDO;
use PosCore\Core\Audit\AuditLogger;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Exceptions\NotFoundException;
use PosCore\Core\Exceptions\ValidationException;
use PosCore\Core\Text\PhoneVe;
use Throwable;

final class CustomerService
{
    public const array ALLOWED_DOC_TYPES = ['V', 'E', 'J', 'G', 'P'];

    public function __construct(
        private readonly PDO $pdo,
        private readonly CustomerRepository $customerRepo,
        private readonly AuditLogger $auditLogger,
    ) {}

    /**
     * @param array<string, mixed> $query
     * @return array<string, mixed>
     */
    public function list(array $query): array
    {
        $rawQ = trim((string) ($query['q'] ?? ''));
        $activeFilter = null;
        if (isset($query['activo']) && $query['activo'] !== '') {
            $val = strtolower(trim((string) $query['activo']));
            if (in_array($val, ['1', 'true'], true)) {
                $activeFilter = true;
            } elseif (in_array($val, ['0', 'false'], true)) {
                $activeFilter = false;
            }
        }

        $limit = max(1, min(200, (int) ($query['limite'] ?? 50)));
        $offset = max(0, (int) ($query['desplazamiento'] ?? 0));

        $result = $this->customerRepo->search([
            'q' => $rawQ,
            'activo' => $activeFilter,
            'limite' => $limit,
            'desplazamiento' => $offset,
        ]);

        return [
            'items' => $result['items'],
            'total' => $result['total'],
            'limite' => $limit,
            'desplazamiento' => $offset,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    public function getById(int $id): array
    {
        $customer = $this->customerRepo->findById($id);
        if ($customer === null) {
            throw new NotFoundException('Cliente no encontrado.');
        }

        return $customer;
    }

    /**
     * @return array<string, mixed>
     */
    public function findByDocument(string $docTypeRaw, string $docNumberRaw): array
    {
        $docType = strtoupper(trim($docTypeRaw));
        $docNumber = self::normalizeDocumentNumber($docNumberRaw);

        if (!in_array($docType, self::ALLOWED_DOC_TYPES, true) || $docNumber === '') {
            throw new ValidationException('Indica un tipo y numero de documento valido.');
        }

        $customer = $this->customerRepo->findByDocument($docType, $docNumber);
        if ($customer === null) {
            throw new NotFoundException('No se encontro un cliente con ese documento.');
        }

        return $customer;
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed> $actor
     * @return array<string, mixed>
     */
    public function create(array $payload, array $actor, string $ip): array
    {
        $data = self::validatePayload($payload, existing: null);

        if ($this->customerRepo->existsDocument($data['tipo_documento'], $data['numero_documento'])) {
            throw new DomainException(
                'Ya existe un cliente registrado con ese documento.',
                409,
                'DUPLICATE_CUSTOMER_DOCUMENT',
            );
        }

        if ($data['telefono'] !== null) {
            $owner = $this->customerRepo->findPhoneOwner((string) $data['telefono']);
            if ($owner !== null) {
                throw new DomainException(
                    $owner === 'proveedor'
                        ? 'Ese número de teléfono ya está registrado en un proveedor.'
                        : 'Ya existe un cliente registrado con ese número de teléfono.',
                    409,
                    'DUPLICATE_PHONE',
                );
            }
        }

        $this->pdo->beginTransaction();
        try {
            $id = $this->customerRepo->create($data);
            $created = $this->customerRepo->findById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'cliente.crear',
                entityType: 'clientes',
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
    public function update(int $id, array $payload, array $actor, string $ip): array
    {
        $existing = $this->customerRepo->findById($id);
        if ($existing === null) {
            throw new NotFoundException('Cliente no encontrado.');
        }

        $data = self::validatePayload($payload, existing: $existing);

        if ($this->customerRepo->existsDocument($data['tipo_documento'], $data['numero_documento'], excludeId: $id)) {
            throw new DomainException(
                'Ya existe otro cliente registrado con ese documento.',
                409,
                'DUPLICATE_CUSTOMER_DOCUMENT',
            );
        }

        if ($data['telefono'] !== null) {
            $owner = $this->customerRepo->findPhoneOwner((string) $data['telefono'], excludeCustomerId: $id);
            if ($owner !== null) {
                throw new DomainException(
                    $owner === 'proveedor'
                        ? 'Ese número de teléfono ya está registrado en un proveedor.'
                        : 'Ya existe otro cliente registrado con ese número de teléfono.',
                    409,
                    'DUPLICATE_PHONE',
                );
            }
        }

        $this->pdo->beginTransaction();
        try {
            $this->customerRepo->update($id, $data);
            $updated = $this->customerRepo->findById($id);

            $this->auditLogger->record(
                userId: (int) $actor['id'],
                action: 'cliente.actualizar',
                entityType: 'clientes',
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

    public static function normalizeDocumentNumber(string $raw): string
    {
        return strtoupper((string) preg_replace('/[^A-Za-z0-9]/', '', trim($raw)));
    }

    /**
     * @param array<string, mixed> $payload
     * @param array<string, mixed>|null $existing
     * @return array<string, mixed>
     */
    private static function validatePayload(array $payload, ?array $existing): array
    {
        $docType = strtoupper(trim((string) ($payload['tipo_documento'] ?? ($existing['tipo_documento'] ?? 'V'))));
        $docNumber = self::normalizeDocumentNumber(
            (string) ($payload['numero_documento'] ?? ($existing['numero_documento'] ?? '')),
        );
        $name = trim((string) ($payload['nombre'] ?? ($existing['nombre'] ?? '')));

        $phoneRaw = array_key_exists('telefono', $payload)
            ? trim((string) ($payload['telefono'] ?? ''))
            : (string) ($existing['telefono'] ?? '');
        $phone = null;
        $phoneError = null;
        if ($phoneRaw !== '') {
            try {
                $phone = PhoneVe::normalizeOptional($phoneRaw);
            } catch (InvalidArgumentException $e) {
                $phoneError = $e->getMessage();
            }
        }

        $emailRaw = array_key_exists('correo', $payload)
            ? trim((string) ($payload['correo'] ?? ''))
            : (string) ($existing['correo'] ?? '');
        $email = $emailRaw !== '' ? $emailRaw : null;

        $addressRaw = array_key_exists('direccion', $payload)
            ? trim((string) ($payload['direccion'] ?? ''))
            : (string) ($existing['direccion'] ?? '');
        $address = $addressRaw !== '' ? $addressRaw : null;

        $active = array_key_exists('activo', $payload)
            ? (bool) $payload['activo']
            : (bool) ($existing['activo'] ?? true);

        $errors = [];
        if (!in_array($docType, self::ALLOWED_DOC_TYPES, true)) {
            $errors['tipo_documento'] = 'Tipo de documento invalido (usa V, E, J, G o P).';
        }
        if ($docNumber === '' || strlen($docNumber) < 5 || strlen($docNumber) > 20) {
            $errors['numero_documento'] = 'Ingresa un numero de cedula o RIF sin guiones (5 a 20 caracteres).';
        }
        if ($name === '' || mb_strlen($name) > 160) {
            $errors['nombre'] = 'El nombre o razon social es obligatorio (maximo 160 caracteres).';
        }
        if ($phoneError !== null) {
            $errors['telefono'] = $phoneError;
        }
        if ($email !== null && (mb_strlen($email) > 120 || filter_var($email, FILTER_VALIDATE_EMAIL) === false)) {
            $errors['correo'] = 'Ingresa un correo electronico valido.';
        }
        if ($address !== null && mb_strlen($address) > 255) {
            $errors['direccion'] = 'La direccion no puede exceder 255 caracteres.';
        }

        $creditLimitRaw = array_key_exists('limite_credito_usd', $payload)
            ? str_replace(',', '.', trim((string) ($payload['limite_credito_usd'] ?? '0.00')))
            : (string) ($existing['limite_credito_usd'] ?? '0.00');
        $creditLimitUsd = '0.00';
        if ($creditLimitRaw !== '') {
            if (preg_match('/^\d+(\.\d{1,2})?$/', $creditLimitRaw) !== 1) {
                $errors['limite_credito_usd'] = 'Ingresa un limite de credito valido en USD (ej. 100.00).';
            } else {
                $creditLimitUsd = \PosCore\Core\Money\Decimal::roundHalfUp($creditLimitRaw, 2);
            }
        }

        $creditDays = array_key_exists('dias_credito', $payload)
            ? max(0, min(365, (int) $payload['dias_credito']))
            : (int) ($existing['dias_credito'] ?? 0);

        if ($errors !== []) {
            throw new ValidationException('Revisa los datos del cliente.', $errors);
        }

        return [
            'tipo_documento' => $docType,
            'numero_documento' => $docNumber,
            'nombre' => $name,
            'telefono' => $phone,
            'correo' => $email,
            'direccion' => $address,
            'limite_credito_usd' => $creditLimitUsd,
            'dias_credito' => $creditDays,
            'activo' => $active,
        ];
    }
}
