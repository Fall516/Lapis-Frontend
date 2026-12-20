/** Read promises may finish after a deadline; only the selected commit may consume. */
export type PreparedRetrieval<T> = () => T;
export type RetrievalEffects = {
  defer: (effect: () => void) => void;
  undo: (effect: () => void) => void;
};

export async function prepareRetrievalSide(
  read: (effects: RetrievalEffects) => Promise<string>,
  undo: (effect: () => void) => void,
): Promise<PreparedRetrieval<string>> {
  const pending: Array<() => void> = [];
  const value = await read({ defer: (effect) => pending.push(effect), undo });
  let committed = false;
  return () => {
    if (!committed) {
      committed = true;
      try { for (const effect of pending) effect(); } catch { return ''; }
    }
    return value;
  };
}

export type RetrievalSelectionOwner = { active: boolean };

/** No await between the cancellation check and consumption of the winning result. */
export function commitSelectedRetrieval<T>(
  selected: PreparedRetrieval<T> | null,
  owner: RetrievalSelectionOwner,
  isCancelled: () => boolean,
  fallback: T,
): T {
  const allowed = owner.active && !isCancelled();
  owner.active = false;
  return selected && allowed ? selected() : fallback;
}
