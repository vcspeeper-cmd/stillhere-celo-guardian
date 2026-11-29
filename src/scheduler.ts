import type { RunContext, Store } from './db.js';

export function startScheduler(store: Store, execute: (run: RunContext) => Promise<void>, onError: (error: unknown) => void, onChange: (planId: string) => void, interval = 1000) {
  let active: Promise<void> | undefined;
  const timer = setInterval(() => {
    try {
      const now = Date.now();
      for (const { id } of store.openGrace(now)) onChange(id);
      if (active) return;
      const claimed = store.claimDue(now);
      if (claimed) active = execute(claimed).catch(onError).finally(() => { active = undefined; });
    } catch (error) { onError(error); }
  }, interval);
  return async () => { clearInterval(timer); await active; };
}
