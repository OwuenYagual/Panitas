import { describe, expect, it } from 'vitest';
import { createQrMatrix } from './qr-code';

describe('createQrMatrix', () => {
  it('creates a version 3 matrix with finder patterns for the invite URL', () => {
    const matrix = createQrMatrix('http://localhost:4200/join/123456');
    expect(matrix).toHaveLength(29);
    expect(matrix.every((row) => row.length === 29)).toBe(true);
    expect(matrix[0].slice(0, 7)).toEqual([true, true, true, true, true, true, true]);
    expect(matrix[0].slice(-7)).toEqual([true, true, true, true, true, true, true]);
  });
  it('rejects payloads over the supported byte capacity', () => {
    expect(() => createQrMatrix('x'.repeat(54))).toThrow(/demasiado largo/);
  });
});
