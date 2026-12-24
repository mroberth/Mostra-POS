<?php

declare(strict_types=1);

/**
 * Agente local ligero POS-80C (v1) para desarrollo y pruebas LAN.
 * Ejecutar: php -S 127.0.0.1:9100 print-agent/server.php
 *
 * Implementa el contrato consumido por frontend/src/shared/printing/printAdapter.ts:
 *   GET  /health       -> estado del agente
 *   POST /print        -> construye el ticket a 42 columnas sin truncar montos y lo guarda/imprime
 *   POST /drawer/open  -> pulso de apertura de cajon RJ11
 */

require_once dirname(__DIR__) . '/backend/vendor/autoload.php';

use PosCore\Modules\Printing\Pos80cReceiptBuilder;

header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, Accept');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');

if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
    http_response_code(204);
    exit;
}

$path = parse_url((string) ($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH) ?: '/';
$method = strtoupper((string) ($_SERVER['REQUEST_METHOD'] ?? 'GET'));

header('Content-Type: application/json; charset=utf-8');

if ($method === 'GET' && $path === '/health') {
    echo json_encode([
        'ok' => true,
        'agent' => 'mostra-print-agent-v1',
        'mode' => 'agente_escpos',
        'columns' => Pos80cReceiptBuilder::DEFAULT_COLUMNS,
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($method === 'POST' && $path === '/print') {
    $raw = file_get_contents('php://input') ?: '{}';
    $payload = json_decode($raw, true);
    $document = is_array($payload['document'] ?? null) ? $payload['document'] : null;

    if ($document === null) {
        http_response_code(422);
        echo json_encode(['ok' => false, 'error' => 'Payload document requerido.']);
        exit;
    }

    $plain = Pos80cReceiptBuilder::buildPlainText($document);
    $escPos = Pos80cReceiptBuilder::buildEscPosBinary($document);
    $devicePath = getenv('POS_PRINTER_DEVICE') ?: '';

    if ($devicePath !== '' && is_writable($devicePath)) {
        file_put_contents($devicePath, $escPos);
    }

    $spoolDir = __DIR__ . '/spool';
    if (!is_dir($spoolDir)) {
        mkdir($spoolDir, 0775, true);
    }
    $ticketNo = preg_replace('/[^A-Za-z0-9_-]/', '', (string) ($document['numero_venta'] ?? 'ticket'));
    file_put_contents($spoolDir . '/' . $ticketNo . '.txt', $plain);

    echo json_encode([
        'ok' => true,
        'spooled' => true,
        'columns' => (int) ($document['columnas'] ?? Pos80cReceiptBuilder::DEFAULT_COLUMNS),
        'preview_length' => strlen($plain),
    ], JSON_UNESCAPED_UNICODE);
    exit;
}

if ($method === 'POST' && $path === '/drawer/open') {
    $devicePath = getenv('POS_PRINTER_DEVICE') ?: '';
    if ($devicePath !== '' && is_writable($devicePath)) {
        file_put_contents($devicePath, "\x1B\x70\x00\x19\xFA");
    }
    echo json_encode(['ok' => true, 'drawer_pulse_sent' => true]);
    exit;
}

http_response_code(404);
echo json_encode(['ok' => false, 'error' => 'Ruta no encontrada en print-agent.']);
