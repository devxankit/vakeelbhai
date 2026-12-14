import { ecCodewords, qrMatrix } from '../src/utils/qr';

describe('QR code on the membership card', () => {
  it('error correction matches the published "HELLO WORLD" 1-M example', () => {
    const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
    expect(ecCodewords(data, 10)).toEqual([196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
  });

  it('picks the smallest version and refuses what it cannot encode', () => {
    expect(qrMatrix('VB-AD-00001')?.length).toBe(21);
    expect(qrMatrix('x'.repeat(18))?.length).toBe(25);
    expect(qrMatrix('x'.repeat(106))?.length).toBe(37);
    expect(qrMatrix('x'.repeat(107))).toBeNull();
    expect(qrMatrix('')).toBeNull();
    expect(qrMatrix('वकील')).toBeNull();
  });

  it('reads back as the same text, following the standard step by step', () => {
    // The published format strings for level L, masks 0 to 7.
    const FORMATS = ['111011111000100', '111001011110011', '111110110101010', '111100010011101', '110011000101111', '110001100011000', '110110001000001', '110100101110110'];
    const FLIP = [
      (i: number, j: number) => (i + j) % 2,
      (i: number) => i % 2,
      (_i: number, j: number) => j % 3,
      (i: number, j: number) => (i + j) % 3,
      (i: number, j: number) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2,
      (i: number, j: number) => ((i * j) % 2) + ((i * j) % 3),
      (i: number, j: number) => (((i * j) % 2) + ((i * j) % 3)) % 2,
      (i: number, j: number) => (((i * j) % 3) + ((i + j) % 2)) % 2,
    ];
    for (const text of ['VB-AD-00001', 'VAKEELBHAI VB-AD-00001 MP/1287/2014', 'x'.repeat(106)]) {
      const m = qrMatrix(text)!;
      const n = m.length;
      const bit = (r: number, c: number) => (m[r][c] ? '1' : '0');
      const near = [0, 1, 2, 3, 4, 5, 7, 8].map(c => bit(8, c)).join('') + [7, 5, 4, 3, 2, 1, 0].map(r => bit(r, 8)).join('');
      const far = [1, 2, 3, 4, 5, 6, 7].map(k => bit(n - k, 8)).join('') + [8, 7, 6, 5, 4, 3, 2, 1].map(k => bit(8, n - k)).join('');
      expect(far).toBe(near);
      const mask = FORMATS.indexOf(near);
      expect(mask).toBeGreaterThanOrEqual(0);
      expect(m[n - 8][8]).toBe(true);
      const reserved = (r: number, c: number) =>
        (r < 9 && c < 9) || (r < 9 && c >= n - 8) || (r >= n - 8 && c < 9) || r === 6 || c === 6 || (n > 21 && r >= n - 9 && r <= n - 5 && c >= n - 9 && c <= n - 5);
      const columns = Array.from({ length: n }, (_, i) => n - 1 - i).filter(c => c !== 6);
      let bits = '';
      for (let p = 0; p < columns.length; p += 2) {
        for (let s = 0; s < n; s++) {
          const r = (p / 2) % 2 === 0 ? n - 1 - s : s;
          for (const c of [columns[p], columns[p + 1]]) {
            if (!reserved(r, c)) bits += (bit(r, c) === '1') !== (FLIP[mask](r, c) === 0) ? '1' : '0';
          }
        }
      }
      const num = (at: number, len: number) => parseInt(bits.slice(at, at + len), 2);
      expect(num(0, 4)).toBe(4);
      expect(num(4, 8)).toBe(text.length);
      expect(Array.from({ length: text.length }, (_, i) => String.fromCharCode(num(12 + i * 8, 8))).join('')).toBe(text);
    }
  });

  it('different members get different codes', () => {
    expect(qrMatrix('VB-AD-00001')).not.toEqual(qrMatrix('VB-AD-00002'));
  });
});
