/**
 * Generador offline mínimo de código QR (ISO/IEC 18004, modo Byte, ECC-L, versiones 1–6).
 * Cero dependencias externas ni CDNs; pensado para vista previa de tickets en LAN offline (PER-03).
 */

export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

// Capacidad de codewords de datos / ECC por versión (ECC-L)
const QR_VERSION_SPEC: Record<number, { dataBytes: number; ecBytes: number; align: number[] }> = {
  1: { dataBytes: 19, ecBytes: 7, align: [] },
  2: { dataBytes: 34, ecBytes: 10, align: [6, 18] },
  3: { dataBytes: 55, ecBytes: 15, align: [6, 22] },
  4: { dataBytes: 80, ecBytes: 20, align: [6, 26] },
  5: { dataBytes: 108, ecBytes: 26, align: [6, 30] },
  6: { dataBytes: 136, ecBytes: 18, align: [6, 34] }, // 2 bloques para v6 si se necesitara
};

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Array(ecLen).fill(0);
  for (const byte of data) {
    const factor = byte ^ res[0];
    res.shift();
    res.push(0);
    for (let i = 0; i < ecLen; i++) {
      res[i] ^= gfMul(gen[i + 1], factor);
    }
  }
  return res;
}

function bchFormatInfo(mask: number): number {
  // ECC-L = 01
  const data = (0b01 << 3) | mask;
  let d = data << 10;
  const g = 0b10100110111;
  for (let i = 14; i >= 10; i--) {
    if ((d >> i) & 1) d ^= g << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

function encodeDataBytes(text: string): { version: number; codewords: number[] } | null {
  const rawBytes = Array.from(new TextEncoder().encode(text));
  let version = 1;
  while (version <= 5 && rawBytes.length + 2 > QR_VERSION_SPEC[version].dataBytes) {
    version++;
  }
  if (version > 5) return null;

  const spec = QR_VERSION_SPEC[version];
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Modo Byte
  pushBits(rawBytes.length, 8);
  for (const b of rawBytes) pushBits(b, 8);

  const maxBits = spec.dataBytes * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
    data.push(byte);
  }
  let padToggle = true;
  while (data.length < spec.dataBytes) {
    data.push(padToggle ? 0xec : 0x11);
    padToggle = !padToggle;
  }

  const ecc = rsComputeEcc(data, spec.ecBytes);
  return { version, codewords: [...data, ...ecc] };
}

export function generateQrMatrix(text: string): QrMatrix | null {
  const clean = text.trim();
  if (!clean) return null;

  const encoded = encodeDataBytes(clean);
  if (!encoded) return null;

  const { version, codewords } = encoded;
  const size = 17 + version * 4;
  const modules: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));

  const setModule = (r: number, c: number, dark: boolean, isFunc = true) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark;
    if (isFunc) reserved[r][c] = true;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const inside = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const core = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        setModule(r0 + r, c0 + c, inside && (border || core));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Alignment patterns
  const align = QR_VERSION_SPEC[version].align;
  for (const ar of align) {
    for (const ac of align) {
      if ((ar === 6 && ac === 6) || (ar === 6 && ac === size - 7) || (ar === size - 7 && ac === 6)) {
        continue;
      }
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
          setModule(ar + r, ac + c, dark);
        }
      }
    }
  }

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setModule(6, i, i % 2 === 0);
    setModule(i, 6, i % 2 === 0);
  }

  // Dark module & reserve format info
  setModule(size - 8, 8, true);
  for (let i = 0; i < 9; i++) {
    reserved[8][i] = true;
    reserved[i][8] = true;
  }
  for (let i = 0; i < 8; i++) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }

  // Data bit placement (zigzag)
  const bits: number[] = [];
  for (const cw of codewords) {
    for (let i = 7; i >= 0; i--) bits.push((cw >> i) & 1);
  }
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col >= 1; col -= 2) {
    if (col === 6) col--;
    for (let i = 0; i < size; i++) {
      const r = upward ? size - 1 - i : i;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (reserved[r][c]) continue;
        const bit = bitIdx < bits.length ? bits[bitIdx++] === 1 : false;
        // Máscara 0: (r + c) % 2 === 0
        modules[r][c] = ((r + c) % 2 === 0) ? !bit : bit;
      }
    }
    upward = !upward;
  }

  // Format info for ECC-L + mask 0
  const fmt = bchFormatInfo(0);
  for (let i = 0; i <= 5; i++) setModule(8, i, ((fmt >> i) & 1) === 1);
  setModule(8, 7, ((fmt >> 6) & 1) === 1);
  setModule(8, 8, ((fmt >> 7) & 1) === 1);
  setModule(7, 8, ((fmt >> 8) & 1) === 1);
  for (let i = 9; i < 15; i++) setModule(14 - i, 8, ((fmt >> i) & 1) === 1);
  for (let i = 0; i < 8; i++) setModule(size - 1 - i, 8, ((fmt >> i) & 1) === 1);
  for (let i = 8; i < 15; i++) setModule(8, size - 15 + i, ((fmt >> i) & 1) === 1);

  return { size, modules };
}
