/**
 * Conversor cliente (Canvas -> 1-bit monocromo) para logotipo térmico ESC/POS GS v 0 (PER-02).
 * Opera 100% offline sin requerir ext-gd en el servidor PHP.
 */

export interface ThermalBitmapResult {
  previewDataUrl: string;
  width: number;
  height: number;
  widthBytes: number;
  escPosBase64: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export async function convertImageUrlToEscPosBitmap(
  imageUrl: string,
  maxWidth = 384,
  threshold = 175,
): Promise<ThermalBitmapResult> {
  const img = new Image();
  img.crossOrigin = 'anonymous';

  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('No se pudo cargar el logotipo para generar la vista térmica.'));
    img.src = imageUrl;
  });

  const safeWidth = Math.max(8, Math.min(maxWidth, img.naturalWidth || maxWidth));
  const alignedWidth = Math.ceil(safeWidth / 8) * 8;
  const scale = alignedWidth / Math.max(1, img.naturalWidth || alignedWidth);
  const targetHeight = Math.max(8, Math.min(200, Math.round((img.naturalHeight || 64) * scale)));

  const canvas = document.createElement('canvas');
  canvas.width = alignedWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo para conversión térmica.');
  }

  // Fondo blanco sólido para logotipos con transparencia
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, alignedWidth, targetHeight);
  ctx.drawImage(img, 0, 0, alignedWidth, targetHeight);

  const imageData = ctx.getImageData(0, 0, alignedWidth, targetHeight);
  const { data } = imageData;
  const widthBytes = alignedWidth / 8;
  const rasterData = new Uint8Array(widthBytes * targetHeight);

  // Umbral + actualización de preview en blanco/negro real
  for (let y = 0; y < targetHeight; y++) {
    for (let x = 0; x < alignedWidth; x++) {
      const idx = (y * alignedWidth + x) * 4;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      const isBlack = lum < threshold;
      const c = isBlack ? 10 : 255;
      data[idx] = c;
      data[idx + 1] = c;
      data[idx + 2] = c;
      data[idx + 3] = 255;

      if (isBlack) {
        const byteIndex = y * widthBytes + Math.floor(x / 8);
        const bit = 7 - (x % 8);
        rasterData[byteIndex] |= 1 << bit;
      }
    }
  }

  ctx.putImageData(imageData, 0, 0);

  // Encabezado ESC/POS GS v 0 m xL xH yL yH
  const full = new Uint8Array(8 + rasterData.length);
  full[0] = 0x1d;
  full[1] = 0x76;
  full[2] = 0x30;
  full[3] = 0x00;
  full[4] = widthBytes & 0xff;
  full[5] = (widthBytes >> 8) & 0xff;
  full[6] = targetHeight & 0xff;
  full[7] = (targetHeight >> 8) & 0xff;
  full.set(rasterData, 8);

  return {
    previewDataUrl: canvas.toDataURL('image/png'),
    width: alignedWidth,
    height: targetHeight,
    widthBytes,
    escPosBase64: bytesToBase64(full),
  };
}
