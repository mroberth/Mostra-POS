/**
 * Firma discreta obligatoria en modo CLIENT (software marca blanca).
 * Usar únicamente en superficies de sistema permitidas: Login, Acerca de o Diagnóstico inicial.
 * Nunca incluir en tickets ni vistas operativas propias del comercio.
 */
export function BrandAttribution() {
  return (
    <footer className="mt-auto border-t border-line-subtle bg-canvas px-4 py-3 text-center">
      <p className="text-[12px] leading-[1.4] font-medium text-ink-secondary">
        Desarrollado por DMR Stack
      </p>
    </footer>
  );
}
