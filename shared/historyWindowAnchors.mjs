const KEY = 'pgy-history-window-anchors-v1';
const LIMIT = 128;
const RESTORE_TTL_MS = 5 * 60 * 1000;
const valid = (key, value) => typeof key === 'string' && key.length > 0 && key.length <= 256
  && typeof value?.id === 'string' && value.id.length > 0 && value.id.length <= 256
  && Number.isSafeInteger(value.keep) && value.keep > 0;

export function createHistoryAnchorStore(storage = () => typeof localStorage === 'undefined' ? undefined : localStorage) {
  const unsaved = new Set();
  const restored = new Set();
  const read = () => {
    try {
      const raw = JSON.parse(storage()?.getItem(KEY) || 'null');
      if (raw?.v !== 1 || !Array.isArray(raw.anchors) || raw.anchors.length > LIMIT) return new Map();
      const now = Date.now();
      return new Map(raw.anchors.filter(row => Array.isArray(row) && row.length === 2 && valid(...row)
        && Number.isSafeInteger(row[1].at) && row[1].at >= now - RESTORE_TTL_MS && row[1].at <= now + 60000)
        .map(([key, value]) => [key, { id: value.id, keep: value.keep, at: value.at }]));
    } catch { return new Map(); }
  };
  const persist = (key, value) => {
    try {
      const target = storage();
      if (!target) return false;
      const saved = read();
      if (valid(key, value)) { saved.delete(key); saved.set(key, { id: value.id, keep: value.keep, at: Date.now() }); }
      else saved.delete(key);
      while (saved.size > LIMIT) saved.delete(saved.keys().next().value);
      target.setItem(KEY, JSON.stringify({ v: 1, anchors: [...saved] }));
      return true;
    } catch { return false; }
  };
  // Persist only stable IDs and the user's count. Message objects and content
  // remain in the existing message store; windowConv validates IDs every read.
  return new class extends Map {
    get(key) {
      const own = super.get(key);
      if (own?.message || unsaved.has(key)) return own;
      const saved = read().get(key);
      if (saved) { super.set(key, saved); restored.add(key); }
      else if (restored.has(key)) { super.delete(key); restored.delete(key); }
      return super.get(key);
    }
    set(key, value) {
      super.set(key, value);
      restored.delete(key);
      persist(key, value) ? unsaved.delete(key) : unsaved.add(key);
      return this;
    }
    delete(key) {
      const result = super.delete(key);
      restored.delete(key);
      persist(key) ? unsaved.delete(key) : unsaved.add(key);
      return result;
    }
    keys() {
      const saved = read();
      for (const key of restored) if (!saved.has(key)) { super.delete(key); restored.delete(key); }
      for (const [key, value] of saved) if (!super.has(key) && !unsaved.has(key)) {
        super.set(key, value); restored.add(key);
      }
      return super.keys();
    }
    clear() {
      for (const key of read().keys()) unsaved.add(key);
      super.clear(); restored.clear(); try { storage()?.removeItem(KEY); unsaved.clear(); } catch {}
    }
  }();
}
