const MAX_STREAMS = 128;

export class PlanEvents {
  #channels = new Map<string, Set<(closed?: boolean) => void>>();
  #count = 0;

  subscribe(id: string, notify: (closed?: boolean) => void) {
    if (this.#count >= MAX_STREAMS) return;
    const callbacks = this.#channels.get(id) ?? new Set();
    this.#channels.set(id, callbacks);
    callbacks.add(notify);
    this.#count++;
    return () => {
      if (callbacks.delete(notify)) this.#count--;
      if (!callbacks.size) this.#channels.delete(id);
    };
  }
  publish(id: string) { for (const notify of this.#channels.get(id) ?? []) notify(); }
  close() { for (const callbacks of this.#channels.values()) for (const notify of callbacks) notify(true); }
}
