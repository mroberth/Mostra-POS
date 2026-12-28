<?php

declare(strict_types=1);

use PosCore\Core\Config\Env;
use PosCore\Core\Database\Connection;
use PosCore\Core\Exceptions\ExceptionHandler;
use PosCore\Core\Exceptions\RepositoryException;
use PosCore\Core\Http\Middlewares\CorsMiddleware;
use PosCore\Core\Http\Middlewares\RateLimitMiddleware;
use PosCore\Core\Http\Request;
use PosCore\Core\Http\Response;
use PosCore\Core\Http\Router;

// En servidor embebido de PHP (desarrollo LAN), servir archivos estaticos WebP desde public/uploads/
if (PHP_SAPI === 'cli-server') {
    $uriPath = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
    if (is_string($uriPath) && str_starts_with($uriPath, '/uploads/')) {
        $staticFile = realpath(__DIR__ . $uriPath);
        $uploadsRoot = realpath(__DIR__ . '/uploads');
        if ($staticFile !== false && $uploadsRoot !== false && str_starts_with($staticFile, $uploadsRoot) && is_file($staticFile)) {
            return false;
        }
    }
}

require_once dirname(__DIR__) . '/vendor/autoload.php';

$rootDir = dirname(__DIR__);
if (is_file($rootDir . '/.env')) {
    Env::load($rootDir . '/.env');
} elseif (is_file($rootDir . '/.env.example')) {
    Env::load($rootDir . '/.env.example');
}

$timezone = Env::get('APP_TIMEZONE', 'America/Caracas') ?? 'America/Caracas';
date_default_timezone_set($timezone);

ExceptionHandler::register();

/**
 * Controlador independiente (sin clases) para verificacion de salud LAN + MariaDB.
 */
function healthCheckController(Request $request): void
{
    $timestamp = (new DateTimeImmutable('now'))->format(DateTimeInterface::ATOM);
    $timezone = date_default_timezone_get();

    try {
        $pdo = Connection::get();
        $stmt = $pdo->query('SELECT 1');
        $dbConnected = $stmt !== false && (int) $stmt->fetchColumn() === 1;
    } catch (RepositoryException|PDOException) {
        $dbConnected = false;
    }

    if (!$dbConnected) {
        Response::error(
            code: 'DATABASE_UNAVAILABLE',
            message: 'Servidor API LAN activo, pero sin conexion a MariaDB.',
            status: 503,
            details: [
                'service' => 'mostra-api',
                'database_connected' => false,
                'timezone' => $timezone,
                'timestamp' => $timestamp,
            ],
        );
        return;
    }

    Response::json([
        'status' => 'online',
        'service' => 'mostra-api',
        'php_version' => PHP_VERSION,
        'timezone' => $timezone,
        'database' => [
            'connected' => true,
            'engine' => 'mariadb',
        ],
        'timestamp' => $timestamp,
    ]);
}

require_once $rootDir . '/src/Modules/Auth/Routes.php';
require_once $rootDir . '/src/Modules/Settings/Routes.php';
require_once $rootDir . '/src/Modules/ExchangeRates/Routes.php';
require_once $rootDir . '/src/Modules/Catalog/Routes.php';
require_once $rootDir . '/src/Modules/Customers/Routes.php';
require_once $rootDir . '/src/Modules/CashRegister/Routes.php';
require_once $rootDir . '/src/Modules/Sales/Routes.php';
require_once $rootDir . '/src/Modules/Quotes/Routes.php';
require_once $rootDir . '/src/Modules/CreditNotes/Routes.php';
require_once $rootDir . '/src/Modules/Inventory/Routes.php';
require_once $rootDir . '/src/Modules/Reports/Routes.php';
require_once $rootDir . '/src/Modules/Printing/Routes.php';
require_once $rootDir . '/src/Modules/Receivables/Routes.php';
require_once $rootDir . '/src/Modules/Purchases/Routes.php';
require_once $rootDir . '/src/Modules/Fiscal/Routes.php';
require_once $rootDir . '/src/Modules/Diagnostics/Routes.php';
require_once $rootDir . '/src/Modules/System/Routes.php';

$router = new Router();
$router
    ->addMiddleware(new CorsMiddleware())
    ->addMiddleware(new RateLimitMiddleware());

$router->get('/api/health', 'healthCheckController');

\PosCore\Modules\Auth\registerAuthRoutes($router);
\PosCore\Modules\Settings\registerSettingsRoutes($router);
\PosCore\Modules\ExchangeRates\registerExchangeRateRoutes($router);
\PosCore\Modules\Catalog\registerCatalogRoutes($router);
\PosCore\Modules\Customers\registerCustomerRoutes($router);
\PosCore\Modules\CashRegister\registerCashRegisterRoutes($router);
\PosCore\Modules\Sales\registerSalesRoutes($router);
\PosCore\Modules\Quotes\registerQuotesRoutes($router);
\PosCore\Modules\CreditNotes\registerCreditNotesRoutes($router);
\PosCore\Modules\Inventory\registerInventoryRoutes($router);
\PosCore\Modules\Reports\registerReportsRoutes($router);
\PosCore\Modules\Printing\registerPrintingRoutes($router);
\PosCore\Modules\Receivables\registerReceivablesRoutes($router);
\PosCore\Modules\Purchases\registerPurchasesRoutes($router);
\PosCore\Modules\Fiscal\registerFiscalRoutes($router);
\PosCore\Modules\Diagnostics\registerDiagnosticsRoutes($router);
\PosCore\Modules\System\registerSystemRoutes($router);

try {
    $router->dispatch(Request::fromGlobals());
} catch (Throwable $e) {
    ExceptionHandler::handle($e);
}
