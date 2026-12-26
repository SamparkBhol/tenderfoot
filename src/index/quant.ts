export const DIM = 256;
export const WORDS = DIM / 32;
export const SCALE = 360;

export function normalise(v: ArrayLike<number>): Float32Array {
  const out = new Float32Array(DIM);
  let sum = 0;
  for (let i = 0; i < DIM; i++) {
    const x = Number(v[i]) || 0;
    out[i] = x;
    sum += x * x;
  }
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < DIM; i++) out[i] /= norm;
  return out;
}

export function toInt8(v: Float32Array): Int8Array {
  const out = new Int8Array(DIM);
  for (let i = 0; i < DIM; i++) {
    const x = Math.round(v[i] * SCALE);
    out[i] = x > 127 ? 127 : x < -127 ? -127 : x;
  }
  return out;
}

export function toCode(v: ArrayLike<number>): Uint32Array {
  const code = new Uint32Array(WORDS);
  for (let i = 0; i < DIM; i++) if (v[i] > 0) code[i >>> 5] |= 1 << (i & 31);
  return code;
}

export function popcount(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}
