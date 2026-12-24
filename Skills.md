# 🛠️ Skills.md — Procedimientos y Recetas de Código Reutilizables

Patrones obligatorios que el agente debe seguir para mantener consistencia en todo **Mostra**.

## 1. Receta Backend: Controlador sin Clases → Service → Repository (PHP 8.5)

Cada módulo vive bajo `backend/src/Modules/<Modulo>/` con `Routes.php`, `Controller.php`, `Service.php`, `Repository.php` y `DTO/`.

### Controlador (funciones independientes, solo HTTP)

```php
<?php
declare(strict_types=1);

namespace PosCore\Modules\Sales;

use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Database\Connection;

function createSaleController(Request $request): void
{
    $payload = $request->json();
    $user    = $request->user(); // Inyectado por AuthMiddleware

    $pdo     = Connection::get();
    $service = new SaleService(
        pdo: $pdo,
        saleRepo: new SaleRepository($pdo),
        stockRepo: new StockRepository($pdo),
        rateRepo: new ExchangeRateRepository($pdo),
    );

    $result = $service->createSale($payload, $user);

    Response::json($result, 201);
}
```

### Service (lógica de negocio + transacción + `bcmath`)

```php
<?php
declare(strict_types=1);

namespace PosCore\Modules\Sales;

use PDO;
use PosCore\Core\Exceptions\DomainException;
use PosCore\Core\Money\Decimal;

final class SaleService
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly SaleRepository $saleRepo,
        private readonly StockRepository $stockRepo,
        private readonly ExchangeRateRepository $rateRepo,
    ) {}

    public function createSale(array $data, array $user): array
    {
        if (empty($data['items'])) {
            throw new DomainException('La venta debe contener al menos un producto.', 422);
        }

        $rate = $this->rateRepo->getActiveRate(); // string DECIMAL(14,4)

        $this->pdo->beginTransaction();
        try {
            // 1. Calcular subtotales, IVA, IGTF y vuelto usando Decimal (bcmath)
            // 2. Validar cobertura de pagos sin mezclar monedas
            // 3. Insertar en ventas + detalle_ventas (con snapshot de tasa_bcv y costo_usd_historico) + pagos
            // 4. Insertar en movimientos_inventario (append-only) y actualizar niveles_inventario
            $saleId = $this->saleRepo->insertSale(/* ... */);

            $this->pdo->commit();
            return $this->saleRepo->findReceiptPayload($saleId);
        } catch (\Throwable $e) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $e;
        }
    }
}
```

### Repository (solo PDO preparado + mapeo de errores)

```php
<?php
declare(strict_types=1);

namespace PosCore\Modules\Sales;

use PDO;
use PDOException;
use PosCore\Core\Exceptions\RepositoryException;

final class SaleRepository
{
    public function __construct(private readonly PDO $pdo) {}

    public function findById(int $id): ?array
    {
        try {
            $stmt = $this->pdo->prepare('SELECT * FROM ventas WHERE id = :id LIMIT 1');
            $stmt->execute([':id' => $id]);
            $row = $stmt->fetch(PDO::FETCH_ASSOC);

            return $row !== false ? $row : null;
        } catch (PDOException $e) {
            throw new RepositoryException('Error consultando la venta.', previous: $e);
        }
    }
}
```

## 2. Contrato Estándar de Respuestas JSON y Errores

El manejador global de excepciones en `Core` captura `ValidationException` (422), `AuthException` (401/403), `DomainException` (400/409/422), `NotFoundException` (404) y `RepositoryException` (500, ocultando detalles SQL en producción).

- **Éxito:**

```json
{
  "ok": true,
  "data": {},
  "meta": {}
}
```

- **Error:**

```json
{
  "ok": false,
  "error": {
    "code": "INSUFFICIENT_PAYMENT",
    "message": "El monto pagado no cubre el total de la factura.",
    "details": {}
  }
}
```

## 3. Receta de Precisión Monetaria (`bcmath`)

- Nunca operar montos con operadores aritméticos nativos de PHP.
- Centralizar operaciones en `Core\Money\Decimal`:
  - `Decimal::add(string $a, string$b, int $scale = 2): string` - `Decimal::mul(string $a, string $b, int$scale = 4): string`
  - `Decimal::toVes(string $usd, string$bcvRate): string` (redondeo consistente _half-up_ a 2 decimales).
- En respuestas JSON, enviar montos formateados como strings exactos (`"12.50"`) o números controlados a 2/4 decimales definidos en el contrato.

## 4. Receta de Migraciones y Pruebas

- **Migraciones y Seeders:** Ubicadas en `backend/database/migrations/` y `backend/database/seeds/` usando **Phinx** (`composer migrate`, `composer seed`). Cada tabla debe usar `ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci` y nomenclatura 100% en español (`snake_case`, minúsculas, sin tildes ni `ñ`). Nota Phinx 0.16: los seeders ya se ejecutan dentro de una transacción PDO abierta por Phinx; verificar `!$pdo->inTransaction()` antes de invocar `beginTransaction()`.
- **Piezas transversales ya disponibles en `backend/src/Core/`:** `Connection` (PHP 8.5 `Pdo\Mysql::ATTR_INIT_COMMAND`), `Router`, `Request` (JSON + `files()`), `Response`, `CorsMiddleware`, `RateLimitMiddleware`, `AuthMiddleware`, `PermissionMiddleware`, `TokenManager`, `AuditLogger`, `SearchNormalizer`, `WebpImageProcessor` y `Decimal` (`bcmath`).
- **Tests (PHPUnit):** Todo caso de uso financiero debe incluir pruebas unitarias/integración en `backend/tests/` cubriendo:
  1. Venta mixta (ej. efectivo `$` + Pago Móvil `Bs`) con vuelto en otra moneda.
  2. Aplicación de Detal vs. Mayor y descuentos.
  3. Cambio de tasa BCV posterior sin alteración de ventas previas.
  4. Restricción de campos sensibles (`costo_usd`) para rol `cajero`.

## 5. Receta Frontend (React + Vite + Tailwind v4)

- **Organización por dominio:** `frontend/src/modules/{auth,pos,catalog,cash,inventory,reports,settings}/` y `frontend/src/shared/{api,components,printing,utils}/`.
- **Tokens y bloques reutilizables (DMR Stack):** Toda la capa visual resuelve exclusivamente a los tokens semánticos centralizados en `frontend/src/index.css` (`bg-canvas`, `bg-surface`, `bg-subtle`, `border-line-subtle`, `text-ink-primary`, `bg-brand-primary`, `bg-brand-accent`, `text-brand-interactive`, `bg-hero-bg`, `status-*`, `rounded-*`, `shadow-floating`); quedan bloqueados los colores y sombras predeterminados de Tailwind. Componer pantallas con los bloques compartidos de `frontend/src/shared/components/` (`AppShell`, `TelemetryTopBar`, `ScreenHeader`, `SearchFilterBar`, `DataCard`, `FormModal`, `FormFields`, `Button`, `StatusBadge`, `MetricCard`, `StateView`, `Toast`, `BrandAttribution`, `Icons`) y resolver siempre `loading`, `empty` y `error`. En listados, mostrar `table` en `>= 640px` y `DataCard` en `< 640px`.
- **Estado de caja y aritmética exacta:** El carrito y cálculos inmediatos de pantalla viven en estado local usando `shared/utils/decimal.ts` (`BigInt`, cero punto flotante) y `modules/pos/posMath.ts` para respuesta `0 ms`. Al cobrar, enviar `expected_exchange_rate` en el payload para que el backend valide consistencia de tasa.
- **Formato visual obligatorio:** Usar helpers centrales `formatUSD(value)`, `formatVES(value)` y `formatRateBCV(value)` (ej. `$12.50` / `Bs. 625,00`) con `tabular-nums` en montos, tasas, fechas y cantidades. Nunca formatear monedas ad-hoc dentro de JSX.
- **Impresión:** Nunca invocar hardware directo desde un componente visual; pasar siempre por `shared/printing/printAdapter.ts`, que intenta enviar el JSON al agente local (`print-agent/server.php` en `http://127.0.0.1:9100`) y, si falla, mantiene el comprobante con reintento o vista previa HTML / 42 cols (`GET /api/ventas/{id}/ticket-pos80c`) sin duplicar la venta.
