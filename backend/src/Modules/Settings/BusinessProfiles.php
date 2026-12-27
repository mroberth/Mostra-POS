<?php

declare(strict_types=1);

namespace PosCore\Modules\Settings;

/**
 * Plantillas / presets de configuracion por rubro comercial en onboarding (PER-01).
 */
final class BusinessProfiles
{
    public const array ALLOWED_CODES = [
        'general',
        'bodegon',
        'ferreteria',
        'repuestos',
        'licoreria',
        'distribuidora',
    ];

    /**
     * @return list<array<string, mixed>>
     */
    public static function all(): array
    {
        return [
            [
                'codigo' => 'bodegon',
                'nombre' => 'Bodegon / Mini-market',
                'descripcion' => 'Cobro rapido en caja con productos pesables, vuelto practico en Bs y venta agil.',
                'configuraciones' => [
                    'perfil.rubro' => 'bodegon',
                    'perfil.moneda_protagonista' => 'USD',
                    'perfil.permitir_fraccionados' => true,
                    'perfil.manejar_garantia_seriales' => false,
                    'perfil.atajos_sugeridos' => ['F2', 'F4', 'F8', 'F10'],
                    'pos.permitir_inventario_negativo' => true,
                    'caja.redondeo_efectivo_ves' => '1',
                ],
            ],
            [
                'codigo' => 'ferreteria',
                'nombre' => 'Ferreteria',
                'descripcion' => 'Soporta ventas por metro/kilo, garantias en herramientas y control de presupuestos.',
                'configuraciones' => [
                    'perfil.rubro' => 'ferreteria',
                    'perfil.moneda_protagonista' => 'USD',
                    'perfil.permitir_fraccionados' => true,
                    'perfil.manejar_garantia_seriales' => true,
                    'perfil.atajos_sugeridos' => ['F2', 'F4', 'F6', 'F8', 'F10'],
                    'pos.permitir_inventario_negativo' => true,
                    'caja.redondeo_efectivo_ves' => '5',
                ],
            ],
            [
                'codigo' => 'repuestos',
                'nombre' => 'Repuestos',
                'descripcion' => 'Inventario estricto sin stock negativo, garantias por categoria y referencias exactas.',
                'configuraciones' => [
                    'perfil.rubro' => 'repuestos',
                    'perfil.moneda_protagonista' => 'USD',
                    'perfil.permitir_fraccionados' => false,
                    'perfil.manejar_garantia_seriales' => true,
                    'perfil.atajos_sugeridos' => ['F2', 'F4', 'F6', 'F10'],
                    'pos.permitir_inventario_negativo' => false,
                    'caja.redondeo_efectivo_ves' => '0',
                ],
            ],
            [
                'codigo' => 'licoreria',
                'nombre' => 'Licoreria',
                'descripcion' => 'Bolivares como referencia rapida en mostrador, redondeo de vuelto en Bs y tickets en espera.',
                'configuraciones' => [
                    'perfil.rubro' => 'licoreria',
                    'perfil.moneda_protagonista' => 'VES',
                    'perfil.permitir_fraccionados' => false,
                    'perfil.manejar_garantia_seriales' => false,
                    'perfil.atajos_sugeridos' => ['F2', 'F8', 'F10'],
                    'pos.permitir_inventario_negativo' => true,
                    'caja.redondeo_efectivo_ves' => '10',
                ],
            ],
            [
                'codigo' => 'distribuidora',
                'nombre' => 'Distribuidora',
                'descripcion' => 'Foco en ventas al Mayor, control estricto de inventario y cuadre exacto sin redondeo.',
                'configuraciones' => [
                    'perfil.rubro' => 'distribuidora',
                    'perfil.moneda_protagonista' => 'USD',
                    'perfil.permitir_fraccionados' => true,
                    'perfil.manejar_garantia_seriales' => false,
                    'perfil.atajos_sugeridos' => ['F2', 'F4', 'F6', 'F8', 'F10'],
                    'pos.permitir_inventario_negativo' => false,
                    'caja.redondeo_efectivo_ves' => '0',
                ],
            ],
        ];
    }

    /**
     * @return array<string, mixed>|null
     */
    public static function find(string $code): ?array
    {
        $normalized = strtolower(trim($code));
        foreach (self::all() as $profile) {
            if ($profile['codigo'] === $normalized) {
                return $profile;
            }
        }
        return null;
    }
}
