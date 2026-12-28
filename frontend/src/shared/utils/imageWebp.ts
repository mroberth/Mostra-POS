/**
 * Conversor local en navegador hacia WebP usando Canvas (sin depender de ext-gd en servidor).
 */

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB
export const ALLOWED_IMAGE_TYPES = ['image/webp', 'image/jpeg', 'image/png'] as const;

export function validateImageFile(file: File): string | null {
  if (!ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    return 'Formato no soportado. Selecciona una imagen PNG, JPG o WebP.';
  }
  if (file.size <= 0) {
    return 'El archivo seleccionado está vacío.';
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return 'La imagen supera el límite máximo de 5 MB.';
  }
  return null;
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('No fue posible leer la imagen seleccionada.'));
    };
    img.src = url;
  });
}

async function renderWebpBlob(
  img: HTMLImageElement,
  maxDimension: number,
  quality = 0.84,
): Promise<Blob> {
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight, 1));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Tu navegador no soporta procesamiento de imágenes.');
  }

  ctx.drawImage(img, 0, 0, width, height);

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('No fue posible optimizar la imagen seleccionada.'));
          return;
        }
        if (blob.type !== 'image/webp') {
          reject(
            new Error(
              'Tu navegador no soporta conversión automática a WebP. Sube la imagen ya en formato .webp.',
            ),
          );
          return;
        }
        resolve(blob);
      },
      'image/webp',
      quality,
    );
  });
}

export async function prepareSingleWebpFormData(
  file: File,
  fieldName = 'logo',
  maxDimension = 320,
): Promise<FormData> {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }
  const img = await loadImageElement(file);
  const webpBlob = await renderWebpBlob(img, maxDimension, 0.85);

  const formData = new FormData();
  formData.append(fieldName, webpBlob, `${fieldName}.webp`);
  return formData;
}
