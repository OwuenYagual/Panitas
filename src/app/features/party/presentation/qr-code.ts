export type QrMatrix = boolean[][];

const VERSION = 3;
const SIZE = VERSION * 4 + 17;
const DATA_CODEWORDS = 55;
const ECC_CODEWORDS = 15;

export function createQrMatrix(value: string): QrMatrix {
  const data = new TextEncoder().encode(value);
  if (data.length > 53)
    throw new Error('El enlace de invitación es demasiado largo para el QR local.');
  const codewords = makeCodewords(data);
  const matrix: (boolean | null)[][] = Array.from({ length: SIZE }, () =>
    Array<boolean | null>(SIZE).fill(null),
  );
  drawFinder(matrix, 0, 0);
  drawFinder(matrix, SIZE - 7, 0);
  drawFinder(matrix, 0, SIZE - 7);
  drawAlignment(matrix, 22, 22);
  for (let i = 8; i < SIZE - 8; i++) {
    if (matrix[6][i] === null) matrix[6][i] = i % 2 === 0;
    if (matrix[i][6] === null) matrix[i][6] = i % 2 === 0;
  }
  reserveFormat(matrix);
  drawCodewords(matrix, codewords);
  applyMask0(matrix);
  drawFormat(matrix);
  return matrix.map((row) => row.map((cell) => cell === true));
}

function makeCodewords(bytes: Uint8Array): number[] {
  const bits: number[] = [];
  appendBits(bits, 0b0100, 4);
  appendBits(bits, bytes.length, 8);
  for (const byte of bytes) appendBits(bits, byte, 8);
  const capacity = DATA_CODEWORDS * 8;
  appendBits(bits, 0, Math.min(4, capacity - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8)
    data.push(bits.slice(i, i + 8).reduce((acc, bit) => (acc << 1) | bit, 0));
  for (let pad = 0xec; data.length < DATA_CODEWORDS; pad ^= 0xec ^ 0x11) data.push(pad);
  return [...data, ...reedSolomonRemainder(data, ECC_CODEWORDS)];
}

function appendBits(bits: number[], value: number, length: number): void {
  for (let shift = length - 1; shift >= 0; shift--) bits.push((value >>> shift) & 1);
}

function gfMultiply(x: number, y: number): number {
  let result = 0;
  for (let i = 7; i >= 0; i--) {
    result = (result << 1) ^ (((result >>> 7) & 1) * 0x11d);
    result ^= ((y >>> i) & 1) * x;
  }
  return result;
}

function reedSolomonRemainder(data: number[], degree: number): number[] {
  let generator = [1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    generator = polynomialMultiply(generator, [1, root]);
    root = gfMultiply(root, 2);
  }
  const result = [...data, ...Array<number>(degree).fill(0)];
  for (let i = 0; i < data.length; i++) {
    const factor = result[i];
    if (factor !== 0)
      for (let j = 0; j < generator.length; j++) result[i + j] ^= gfMultiply(generator[j], factor);
  }
  return result.slice(data.length);
}

function polynomialMultiply(left: number[], right: number[]): number[] {
  const result = Array<number>(left.length + right.length - 1).fill(0);
  left.forEach((a, i) =>
    right.forEach((b, j) => {
      result[i + j] ^= gfMultiply(a, b);
    }),
  );
  return result;
}

function drawFinder(matrix: (boolean | null)[][], left: number, top: number): void {
  for (let dy = -1; dy <= 7; dy++)
    for (let dx = -1; dx <= 7; dx++) {
      const x = left + dx;
      const y = top + dy;
      if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) continue;
      const inside = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
      matrix[y][x] =
        inside &&
        (dx === 0 ||
          dx === 6 ||
          dy === 0 ||
          dy === 6 ||
          (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
    }
}

function drawAlignment(matrix: (boolean | null)[][], cx: number, cy: number): void {
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      matrix[cy + dy][cx + dx] = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
    }
}

function reserveFormat(matrix: (boolean | null)[][]): void {
  for (let i = 0; i <= 5; i++) matrix[i][8] = false;
  matrix[7][8] = false;
  matrix[8][8] = false;
  matrix[8][7] = false;
  for (let i = 9; i < 15; i++) matrix[8][14 - i] = false;
  for (let i = 0; i < 8; i++) matrix[8][SIZE - 1 - i] = false;
  for (let i = 8; i < 15; i++) matrix[SIZE - 15 + i][8] = false;
  matrix[SIZE - 8][8] = true;
}

function drawFormat(matrix: (boolean | null)[][]): void {
  const data = 0b01000; // Error correction L, mask pattern 0.
  let remainder = data;
  for (let i = 0; i < 10; i++) remainder = (remainder << 1) ^ (((remainder >>> 9) & 1) * 0x537);
  const bits = ((data << 10) | remainder) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) !== 0;
  for (let i = 0; i <= 5; i++) matrix[i][8] = bit(i);
  matrix[7][8] = bit(6);
  matrix[8][8] = bit(7);
  matrix[8][7] = bit(8);
  for (let i = 9; i < 15; i++) matrix[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) matrix[8][SIZE - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) matrix[SIZE - 15 + i][8] = bit(i);
  matrix[SIZE - 8][8] = true;
}

function drawCodewords(matrix: (boolean | null)[][], codewords: number[]): void {
  const bits = codewords.flatMap((word) =>
    Array.from({ length: 8 }, (_, index) => (word >>> (7 - index)) & 1),
  );
  let bitIndex = 0;
  let upward = true;
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right--;
    for (let vertical = 0; vertical < SIZE; vertical++) {
      const y = upward ? SIZE - 1 - vertical : vertical;
      for (let offset = 0; offset < 2; offset++) {
        const x = right - offset;
        if (matrix[y][x] !== null) continue;
        matrix[y][x] = bitIndex < bits.length ? bits[bitIndex++] === 1 : false;
      }
    }
    upward = !upward;
  }
}

function applyMask0(matrix: (boolean | null)[][]): void {
  for (let y = 0; y < SIZE; y++)
    for (let x = 0; x < SIZE; x++) {
      if (matrix[y][x] !== null && !isFunctionCell(y, x) && (x + y) % 2 === 0)
        matrix[y][x] = !matrix[y][x];
    }
}

function isFunctionCell(y: number, x: number): boolean {
  const inFinder = (left: number, top: number) =>
    x >= left - 1 && x <= left + 7 && y >= top - 1 && y <= top + 7;
  if (inFinder(0, 0) || inFinder(SIZE - 7, 0) || inFinder(0, SIZE - 7)) return true;
  if (x >= 20 && x <= 24 && y >= 20 && y <= 24) return true;
  if (x === 6 || y === 6) return true;
  if ((x === 8 && (y <= 8 || y >= SIZE - 8)) || (y === 8 && (x <= 8 || x >= SIZE - 8))) return true;
  return false;
}
