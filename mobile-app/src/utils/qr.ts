/* eslint-disable no-bitwise */
/**
 * A small QR code encoder (ISO/IEC 18004): byte mode, error correction level L, versions 1 to 5,
 * so up to 106 ASCII characters. That covers the membership card without another dependency.
 * Returns rows of modules, true = dark. The quiet zone is left to the caller.
 */
const DATA = [19, 34, 55, 80, 108]; // data codewords per version (one block each at level L)
const EC = [7, 10, 15, 20, 26]; // error correction codewords per version

const EXP: number[] = [];
const LOG: number[] = [];
for (let i = 0, x = 1; i < 255; i++) {
  EXP[i] = x;
  LOG[x] = i;
  x *= 2;
  if (x > 255) x = (x % 256) ^ 0x1d;
}
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

/** Reed-Solomon error correction codewords for one block. */
export function ecCodewords(data: number[], n: number) {
  let gen = [1];
  for (let i = 0; i < n; i++) {
    const next = new Array(gen.length + 1).fill(0);
    gen.forEach((g, j) => {
      next[j] ^= g;
      next[j + 1] ^= mul(g, EXP[i]);
    });
    gen = next;
  }
  const rem = [...data, ...new Array(n).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const f = rem[i];
    if (f) gen.forEach((g, j) => (rem[i + j] ^= mul(g, f)));
  }
  return rem.slice(data.length);
}

/** Format information for level L with a mask: 5 data bits, BCH(15,5), XOR mask. */
function formatBits(mask: number) {
  const d = 8 + mask;
  let r = d;
  for (let i = 0; i < 10; i++) r = r >= 512 ? (r * 2) ^ 0x537 : r * 2;
  return (d * 1024 + r) ^ 0x5412;
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0,
  r => r % 2 === 0,
  (_r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

/** The standard's penalty score: lower scans better. */
function penalty(m: boolean[][]) {
  const n = m.length;
  let p = 0;
  const lines = [...m, ...m.map((_, c) => m.map(row => row[c]))];
  for (const l of lines) {
    let run = 1;
    for (let i = 1; i <= n; i++) {
      if (i < n && l[i] === l[i - 1]) run++;
      else {
        if (run >= 5) p += run - 2;
        run = 1;
      }
    }
    const s = l.map(v => (v ? '1' : '0')).join('');
    for (let i = 0; i + 11 <= n; i++) if (['10111010000', '00001011101'].includes(s.slice(i, i + 11))) p += 40;
  }
  let dark = 0;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (m[r][c]) dark++;
      if (r && c && m[r][c] === m[r - 1][c] && m[r][c] === m[r][c - 1] && m[r][c] === m[r - 1][c - 1]) p += 3;
    }
  }
  return p + Math.floor(Math.abs((dark * 100) / (n * n) - 50) / 5) * 10;
}

/** null when the text is empty, not ASCII, or too long. */
export function qrMatrix(text: string): boolean[][] | null {
  const bytes = text.split('').map(ch => ch.charCodeAt(0));
  if (!bytes.length || bytes.some(b => b > 126)) return null;
  const v = DATA.findIndex(d => bytes.length + 2 <= d);
  if (v < 0) return null;

  // Mode 0100, 8-bit length, the bytes, terminator 0000: always a whole number of codewords.
  const nibbles = [4, Math.floor(bytes.length / 16), bytes.length % 16, ...bytes.flatMap(b => [Math.floor(b / 16), b % 16]), 0];
  const data: number[] = [];
  for (let i = 0; i < nibbles.length; i += 2) data.push(nibbles[i] * 16 + nibbles[i + 1]);
  for (let pad = 0xec; data.length < DATA[v]; pad = pad === 0xec ? 0x11 : 0xec) data.push(pad);
  const words = [...data, ...ecCodewords(data, EC[v])];
  const bits = words.map(w => w.toString(2).padStart(8, '0')).join('');

  const n = 21 + 4 * v;
  const base: (boolean | null)[][] = Array.from({ length: n }, () => new Array(n).fill(null));
  const square = (r0: number, c0: number, half: number, dark: (d: number) => boolean) => {
    for (let r = -half; r <= half; r++) {
      for (let c = -half; c <= half; c++) {
        if (base[r0 + r]?.[c0 + c] !== undefined) base[r0 + r][c0 + c] = dark(Math.max(Math.abs(r), Math.abs(c)));
      }
    }
  };
  // Finder patterns with their separators, the alignment pattern, the timing lines, the dark module.
  for (const [r, c] of [[3, 3], [3, n - 4], [n - 4, 3]]) square(r, c, 4, d => d !== 2 && d !== 4);
  if (v > 0) square(n - 7, n - 7, 2, d => d !== 1);
  for (let i = 8; i < n - 8; i++) base[6][i] = base[i][6] = i % 2 === 0;
  // Where the two copies of the 15 format bits go, most significant bit first.
  const first = [[8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8], [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8]];
  const second = Array.from({ length: 15 }, (_, i) => (i < 7 ? [n - 1 - i, 8] : [8, n - 15 + i]));
  for (const [r, c] of [...first, ...second]) base[r][c] = false;
  base[n - 8][8] = true;

  let best: boolean[][] | null = null;
  let bestScore = Infinity;
  MASKS.forEach((flip, k) => {
    const m = base.map(row => [...row]);
    let i = 0;
    let up = true;
    for (let right = n - 1; right > 0; right -= 2) {
      if (right === 6) right--; // the vertical timing line
      for (let step = 0; step < n; step++) {
        const r = up ? n - 1 - step : step;
        for (const c of [right, right - 1]) {
          if (base[r][c] === null) m[r][c] = (bits[i++] === '1') !== flip(r, c);
        }
      }
      up = !up;
    }
    const f = formatBits(k).toString(2).padStart(15, '0');
    for (const at of [first, second]) at.forEach(([r, c], j) => (m[r][c] = f[j] === '1'));
    const score = penalty(m as boolean[][]);
    if (score < bestScore) {
      best = m as boolean[][];
      bestScore = score;
    }
  });
  return best;
}
