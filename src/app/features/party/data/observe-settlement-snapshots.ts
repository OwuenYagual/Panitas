export function observeSettlementSnapshots<T>(
  read: () => Promise<T>,
  adopt: (value: T) => void,
  failed: (error: unknown) => void,
) {
  let dirty = false;
  let reading = false;
  let stopped = false;
  async function refresh() {
    dirty = true;
    if (reading || stopped) return;
    reading = true;
    try {
      while (dirty && !stopped) {
        dirty = false;
        try {
          const value = await read();
          if (!stopped) adopt(value);
        } catch (error) {
          if (!stopped) failed(error);
        }
      }
    } finally {
      reading = false;
    }
  }
  return {
    refresh,
    stop: () => {
      stopped = true;
    },
  };
}
