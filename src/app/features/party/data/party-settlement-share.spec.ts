import { describe, expect, it, vi } from 'vitest';
import { shareSettlement } from './party-settlement-share';

describe('compartir liquidación', () => {
  const clipboard = (writeText: Clipboard['writeText']) => ({ writeText }) as Clipboard;

  it('usa el mismo texto en Web Share', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();
    expect(await shareSettlement('resumen', { share, clipboard: clipboard(writeText) })).toBe(
      'shared',
    );
    expect(share).toHaveBeenCalledWith({ text: 'resumen' });
    expect(writeText).not.toHaveBeenCalled();
  });
  it('no copia al cancelar', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('Cancelado', 'AbortError'));
    const writeText = vi.fn();
    expect(await shareSettlement('resumen', { share, clipboard: clipboard(writeText) })).toBe(
      'cancelled',
    );
    expect(writeText).not.toHaveBeenCalled();
  });
  it('intenta copiar y conserva una opción manual si falla', async () => {
    const share = vi.fn().mockRejectedValue(new Error());
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    const browser = { share, clipboard: clipboard(writeText) };
    expect(await shareSettlement('resumen', browser)).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('resumen');
    expect(await shareSettlement('resumen', browser)).toBe('manual');
  });
});
