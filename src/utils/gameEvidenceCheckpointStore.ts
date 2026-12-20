import { idbAtomicUpdate, idbGet } from './idbStore.ts';
import { reportStorageFailure } from './storageFailure.ts';
import {
  addGameEvidenceCheckpointPending,
  clearVerifiedGameEvidenceCheckpointPending,
  gameEvidenceCheckpointRowsAreValid,
  normalizeGameEvidenceCheckpointPending,
  type GameEvidenceCheckpointPendingFile,
  type GameEvidenceCheckpointRow,
} from './gameEvidenceCheckpointPending.ts';

export const GAME_EVIDENCE_CHECKPOINT_PENDING_KEY = 'pgy-game-evidence-checkpoint-pending-v1';

async function mutateGameEvidenceCheckpointPending(
  mutate: (current: GameEvidenceCheckpointPendingFile) => GameEvidenceCheckpointPendingFile,
  deadlineAt?: number,
): Promise<GameEvidenceCheckpointPendingFile | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    return await idbAtomicUpdate([GAME_EVIDENCE_CHECKPOINT_PENDING_KEY], (values) => {
      // The transaction may have waited for IDB after its explicit checkpoint already expired.
      if (deadlineAt !== undefined && Date.now() >= deadlineAt) return { result: null };
      const next = mutate(normalizeGameEvidenceCheckpointPending(values[GAME_EVIDENCE_CHECKPOINT_PENDING_KEY]));
      if (deadlineAt !== undefined && Date.now() >= deadlineAt) return { result: null };
      return {
        set: { [GAME_EVIDENCE_CHECKPOINT_PENDING_KEY]: next },
        result: next,
      };
    });
  } catch (error) {
    reportStorageFailure(error, '游戏剧情原件换血核验账', { backend: 'indexedDB' });
    return null;
  }
}

export async function readGameEvidenceCheckpointPending(): Promise<GameEvidenceCheckpointPendingFile | null> {
  if (typeof indexedDB === 'undefined') return null;
  try {
    return normalizeGameEvidenceCheckpointPending(
      await idbGet<GameEvidenceCheckpointPendingFile>(GAME_EVIDENCE_CHECKPOINT_PENDING_KEY),
    );
  } catch (error) {
    reportStorageFailure(error, '游戏剧情原件换血核验账', { backend: 'indexedDB' });
    return null;
  }
}

/** 只等本机 IDB 事务提交；不碰网络，供游戏界面在宣布“本轮完成”前建立刷新保险。 */
export async function stageGameEvidenceCheckpointRows(rows: GameEvidenceCheckpointRow[], deadlineAt?: number): Promise<boolean> {
  if (!rows.length) return true;
  const valid = gameEvidenceCheckpointRowsAreValid(rows);
  const next = await mutateGameEvidenceCheckpointPending((current) =>
    addGameEvidenceCheckpointPending(current, rows), deadlineAt);
  return !!next && valid;
}

export async function clearVerifiedGameEvidenceCheckpointRows(rows: GameEvidenceCheckpointRow[], deadlineAt?: number): Promise<boolean> {
  if (!rows.length) return true;
  return !!(await mutateGameEvidenceCheckpointPending((current) =>
    clearVerifiedGameEvidenceCheckpointPending(current, rows), deadlineAt));
}
