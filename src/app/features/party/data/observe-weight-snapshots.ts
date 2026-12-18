import { WeightsError, WeightsEvent, WeightsSnapshot } from '../domain/party-weights.model';
export function observeWeightSnapshots(
  load: () => Promise<WeightsSnapshot>,
  listener: (event: WeightsEvent) => void,
  subscribe?: (refresh: () => void) => () => void,
): () => void {
  let stopped = false,
    busy = false,
    queued = false,
    last = '';
  const refresh = async () => {
    if (stopped) return;
    if (busy) {
      queued = true;
      return;
    }
    busy = true;
    try {
      const snapshot = await load();
      if (stopped) return;
      listener({ kind: 'connection', state: 'connected' });
      const next = JSON.stringify(snapshot);
      if (last !== next) {
        last = next;
        listener({ kind: 'snapshot', snapshot });
      }
    } catch (error) {
      if (!stopped) {
        const code = error instanceof WeightsError ? error.code : 'STORAGE_UNAVAILABLE';
        listener({ kind: 'connection', state: navigator.onLine ? 'reconnecting' : 'offline' });
        listener({ kind: 'error', code, recoverable: code === 'STORAGE_UNAVAILABLE' });
      }
    } finally {
      busy = false;
      if (queued && !stopped) {
        queued = false;
        void refresh();
      }
    }
  };
  const trigger = () => void refresh();
  const offline = () => listener({ kind: 'connection', state: 'offline' });
  const detach = subscribe?.(trigger);
  const timer = window.setInterval(trigger, 1000);
  window.addEventListener('online', trigger);
  window.addEventListener('offline', offline);
  trigger();
  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener('online', trigger);
    window.removeEventListener('offline', offline);
    detach?.();
  };
}
