<?php

declare(strict_types=1);

namespace PosCore\Core\Database;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use PDOException;
use Pdo\Mysql;
use PosCore\Core\Config\Env;
use PosCore\Core\Exceptions\RepositoryException;

final class Connection
{
    private static ?PDO $instance = null;

    private function __construct() {}

    public static function get(): PDO
    {
        if (self::$instance === null) {
            self::$instance = self::create();
        }

        return self::$instance;
    }

    /**
     * @param array{
     *   host?: string,
     *   port?: int|string,
     *   database?: string,
     *   username?: string,
     *   password?: string,
     *   charset?: string,
     *   collation?: string
     * }|null $config
     */
    public static function create(?array $config = null): PDO
    {
        $host = $config['host'] ?? Env::get('DB_HOST', '127.0.0.1');
        $port = (int) ($config['port'] ?? Env::int('DB_PORT', 3306));
        $database = $config['database'] ?? Env::get('DB_DATABASE', 'pos_core');
        $username = $config['username'] ?? Env::get('DB_USERNAME', 'root');
        $password = $config['password'] ?? (Env::get('DB_PASSWORD', '') ?? '');
        $charset = $config['charset'] ?? Env::get('DB_CHARSET', 'utf8mb4');
        $collation = $config['collation'] ?? Env::get('DB_COLLATION', 'utf8mb4_unicode_ci');

        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=%s',
            $host,
            $port,
            $database,
            $charset,
        );

        $tzName = Env::get('APP_TIMEZONE', 'America/Caracas') ?? 'America/Caracas';
        try {
            $tzOffset = (new DateTimeImmutable('now', new DateTimeZone($tzName)))->format('P');
        } catch (\Throwable) {
            $tzOffset = '-04:00';
        }

        $options = [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_STRINGIFY_FETCHES => false,
            Mysql::ATTR_INIT_COMMAND => sprintf("SET NAMES %s COLLATE %s, time_zone = '%s'", $charset, $collation, $tzOffset),
        ];

        try {
            return new PDO($dsn, $username, $password, $options);
        } catch (PDOException $e) {
            throw new RepositoryException(
                message: 'No fue posible establecer conexion con MariaDB.',
                httpStatus: 503,
                errorCode: 'DATABASE_CONNECTION_FAILED',
                previous: $e,
            );
        }
    }

    public static function ping(): bool
    {
        try {
            $stmt = self::get()->query('SELECT 1');
            return $stmt !== false && (int) $stmt->fetchColumn() === 1;
        } catch (PDOException|RepositoryException) {
            return false;
        }
    }

    public static function reset(): void
    {
        self::$instance = null;
    }
}
