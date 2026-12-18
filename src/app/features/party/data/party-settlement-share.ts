export async function shareSettlement(
  text: string,
  browser: Pick<Navigator, 'share' | 'clipboard'> = navigator,
) {
  if (typeof browser.share === 'function') {
    try {
      await browser.share({ text });
      return 'shared';
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'name' in error &&
        error.name === 'AbortError'
      )
        return 'cancelled';
    }
  }
  try {
    if (!browser.clipboard?.writeText) return 'manual';
    await browser.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'manual';
  }
}
