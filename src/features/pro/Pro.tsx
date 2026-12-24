import { useEffect, useState, useSyncExternalStore } from 'react';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { BottomSheet } from '@/ui/BottomSheet';
import { Button } from '@/ui/button';

type State = { owned: boolean; pending: boolean; price?: string; message: string };
const store = registerPlugin<{
  refresh(): Promise<State>;
  buy(): Promise<void>;
  addListener(event: 'state', fn: (s: State) => void): Promise<PluginListenerHandle>;
  prepareReview(): Promise<void>;
  showReview(): Promise<void>;
}>('SpendStore');
const android = Capacitor.getPlatform() === 'android';
let state: State = { owned: false, pending: false, message: 'Available in the Google Play release.' };
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
function update(next: State) {
  state = next;
  listeners.forEach(fn => fn());
}
function unavailable() {
  update({ ...state, price: undefined, message: 'Google Play unavailable. Try restoring later.' });
}
async function refresh() {
  if (!android) return;
  try {
    const before = state;
    const cached = await store.refresh();
    if (before === state) update(cached);
  } catch { unavailable(); }
}
export const usePro = () => useSyncExternalStore(subscribe, () => state).owned;
export const hasPro = () => state.owned;
export const openPro = () => window.dispatchEvent(new Event('ss-pro'));

export function ProSheet() {
  const [open, setOpen] = useState(false);
  const current = useSyncExternalStore(subscribe, () => state);
  useEffect(() => {
    const show = () => { setOpen(true); void refresh(); };
    window.addEventListener('ss-pro', show);
    const listener = android ? store.addListener('state', update) : null;
    void listener?.then(refresh).catch(unavailable);
    return () => {
      window.removeEventListener('ss-pro', show);
      void listener?.then(l => l.remove()).catch(unavailable);
    };
  }, []);
  return <BottomSheet isOpen={open} onClose={() => setOpen(false)} title="SpendSense Pro">
    <div className="px-5 pb-6 space-y-4 type-body">
      <p>One purchase unlocks advanced summary insights and charts, PDF statements and daily or weekly backups when you open the app.</p>
      <p className="type-caption text-[var(--text-secondary)]">No subscription. SMS tracking, budgets, manual entry, PNG statements and manual backups stay free.</p>
      <p role="status">{current.owned ? 'Pro is active. ' : current.pending ? 'Waiting for payment confirmation. ' : ''}{current.message}</p>
      {!current.owned && !current.pending && current.price &&
        <Button className="w-full min-h-[44px]" onClick={() => void store.buy().catch(unavailable)}>Buy once - {current.price}</Button>}
      {android && <Button variant="outline" className="w-full min-h-[44px]" onClick={() => void refresh()}>Restore purchases</Button>}
      <Button variant="outline" className="w-full min-h-[44px]" onClick={() => setOpen(false)}>Close</Button>
    </div>
  </BottomSheet>;
}

let attempted = false;
export function useReviewMilestone(streak: number) {
  useEffect(() => {
    if (!android || attempted || streak < 7) return;
    let active = true;
    const clear = () => active && document.visibilityState === 'visible' &&
      !document.querySelector('[role="dialog"],[role="alert"],input:focus,textarea:focus,[aria-modal="true"]');
    const timer = window.setTimeout(async () => {
      if (!clear()) return;
      attempted = true;
      try {
        await store.prepareReview();
        if (clear()) await store.showReview();
      } catch { /* Reviews are optional and Play controls availability. */ }
    }, 5000);
    return () => { active = false; window.clearTimeout(timer); };
  }, [streak]);
}
