<?php

declare(strict_types=1);

use PosCore\Core\Config\Env;

require_once __DIR__ . '/vendor/autoload.php';

if (is_file(__DIR__ . '/.env')) {
    Env::load(__DIR__ . '/.env');
} elseif (is_file(__DIR__ . '/.env.example')) {
    Env::load(__DIR__ . '/.env.example');
}

return [
    'paths' => [
        'migrations' => '%%PHINX_CONFIG_DIR%%/database/migrations',
        'seeds' => '%%PHINX_CONFIG_DIR%%/database/seeds',
    ],
    'environments' => [
        'default_migration_table' => 'migraciones_esquema',
        'default_environment' => 'default',
        'default' => [
            'adapter' => 'mysql',
            'host' => Env::get('DB_HOST', '127.0.0.1'),
            'name' => Env::get('DB_DATABASE', 'pos_core'),
            'user' => Env::get('DB_USERNAME', 'root'),
            'pass' => Env::get('DB_PASSWORD', ''),
            'port' => Env::int('DB_PORT', 3306),
            'charset' => Env::get('DB_CHARSET', 'utf8mb4'),
            'collation' => Env::get('DB_COLLATION', 'utf8mb4_unicode_ci'),
        ],
    ],
    'version_order' => 'creation',
];
