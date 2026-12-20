export type GroupReplyMode = 'random' | 'fixed';

export const MAX_GROUP_REPLY_TURNS = 16;
export const GROUP_USER_REPLY_ID = '__group_user__';

export type GroupReplySegment = {
  speakerIds: string[];
  /** 每个 speakerId 在原始固定队列里的位置；断线恢复时用它逐格提交游标。 */
  speakerIndexes: number[];
  nextCursor: number;
  waitingForUser: boolean;
  consumedUserTurn: boolean;
  /**
   * 新消息到达时若旧计划仍欠角色回复，先补完这些角色，再把本条消息消费成“我”。
   * 数值表示“我”位于返回的第几个角色之后；发件箱用它持久化跨越点。
   */
  pendingBeforeUserCount?: number;
};

/**
 * Cleans a room-owned fixed speaking plan without inventing speakers.
 * The user is a first-class speaking slot even though they are not a room member.
 * When multi-round replies are off, each role and the user can appear at most once.
 */
export function normalizeGroupReplySequence(
  memberIds: string[],
  sequence: string[] | undefined,
  multiRoundReplies: boolean,
): string[] {
  const speakers = new Set([...memberIds.filter(Boolean), GROUP_USER_REPLY_ID]);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of sequence || []) {
    const id = String(raw || '');
    if (!speakers.has(id)) continue;
    if (!multiRoundReplies && seen.has(id)) continue;
    out.push(id);
    seen.add(id);
    if (out.length >= MAX_GROUP_REPLY_TURNS) break;
  }
  return out;
}

/** 新建/重新保存固定队列时直接停在第一处“我”，避免用 0 猜测用户从哪一格入场。 */
export function initialGroupReplyCursor(sequence: string[]): number {
  const userIndex = sequence.indexOf(GROUP_USER_REPLY_ID);
  return userIndex >= 0 ? userIndex : 0;
}

/**
 * 有“我”的固定队列只有停在“我”才是一轮完整结束；指向角色就说明这格仍须续跑。
 * 无“我”的旧队列沿用原有整轮判定，不能把稳定的 0 误报成未完成。
 */
export function fixedGroupReplyCursorNeedsRole(sequence: string[], savedCursor: number | undefined): boolean {
  if (!sequence.length || !sequence.includes(GROUP_USER_REPLY_ID)) return false;
  const cursor = Number.isInteger(savedCursor) && Number(savedCursor) >= 0 && Number(savedCursor) < sequence.length
    ? Number(savedCursor)
    : initialGroupReplyCursor(sequence);
  return sequence[cursor] !== GROUP_USER_REPLY_ID;
}

/**
 * Returns the exact cyclic run of roles that may speak before the next user slot.
 *
 * A fresh user message is already the user's turn. `alignCurrentUser` therefore
 * consumes the next user slot at/after the saved cursor before collecting roles;
 * it must not make the user send once merely to reach that slot and a second time
 * to consume it. Retries leave this off and continue from the exact persisted role.
 */
export function nextGroupReplySegment(
  sequence: string[],
  savedCursor: number | undefined,
  alignCurrentUser = false,
  preservePendingRoles = false,
): GroupReplySegment {
  if (!sequence.length) return { speakerIds: [], speakerIndexes: [], nextCursor: 0, waitingForUser: false, consumedUserTurn: false };
  const hasUserSlot = sequence.includes(GROUP_USER_REPLY_ID);
  let cursor = Number.isInteger(savedCursor) && Number(savedCursor) >= 0 && Number(savedCursor) < sequence.length
    ? Number(savedCursor)
    : 0;
  let consumedUserTurn = false;
  let pendingBeforeUserCount: number | undefined;

  if (alignCurrentUser && hasUserSlot) {
    // 正常状态应停在“我”。若旧版本/异常恢复把游标留在非零角色格，新消息不能向前找“我”
    // 而把尚欠的角色跳掉：先补到下一处“我”，本条用户消息正好消费该位，再继续下一段。
    // cursor=0 仍保留旧档首次启用时的入场兼容；新保存的房间会直接初始化到第一处“我”。
    if (preservePendingRoles && cursor !== 0 && sequence[cursor] !== GROUP_USER_REPLY_ID) {
      const pendingIds: string[] = [];
      const pendingIndexes: number[] = [];
      for (let scanned = 0; scanned < sequence.length && sequence[cursor] !== GROUP_USER_REPLY_ID; scanned += 1) {
        pendingIds.push(sequence[cursor]);
        pendingIndexes.push(cursor);
        cursor = (cursor + 1) % sequence.length;
      }
      if (sequence[cursor] === GROUP_USER_REPLY_ID) {
        consumedUserTurn = true;
        pendingBeforeUserCount = pendingIds.length;
        cursor = (cursor + 1) % sequence.length;
      }
      const speakerIds = [...pendingIds];
      const speakerIndexes = [...pendingIndexes];
      for (let scanned = 0; scanned < sequence.length && sequence[cursor] !== GROUP_USER_REPLY_ID; scanned += 1) {
        speakerIds.push(sequence[cursor]);
        speakerIndexes.push(cursor);
        cursor = (cursor + 1) % sequence.length;
      }
      return {
        speakerIds,
        speakerIndexes,
        nextCursor: cursor,
        waitingForUser: sequence[cursor] === GROUP_USER_REPLY_ID,
        consumedUserTurn,
        pendingBeforeUserCount,
      };
    }
    for (let offset = 0; offset < sequence.length; offset += 1) {
      const index = (cursor + offset) % sequence.length;
      if (sequence[index] !== GROUP_USER_REPLY_ID) continue;
      consumedUserTurn = true;
      // 这条发件箱可能是在前一项尚未完成时入队，等真正轮到它时游标已经回到“我”。
      // 仍需把持久的跨界标记提交为已消费，否则后半段断线重试会再次跨过下一处“我”。
      if (preservePendingRoles && pendingBeforeUserCount == null) pendingBeforeUserCount = 0;
      cursor = (index + 1) % sequence.length;
      break;
    }
  } else if (sequence[cursor] === GROUP_USER_REPLY_ID) {
    consumedUserTurn = true;
    cursor = (cursor + 1) % sequence.length;
  }

  const speakerIds: string[] = [];
  const speakerIndexes: number[] = [];
  if (!hasUserSlot) {
    // 没有“我”的老队列仍是一条用户消息跑到数组末尾；断线游标在中间时只补余下角色，不回头重复已完成格。
    while (cursor < sequence.length) {
      speakerIds.push(sequence[cursor]);
      speakerIndexes.push(cursor);
      cursor += 1;
    }
    return {
      speakerIds,
      speakerIndexes,
      nextCursor: 0,
      waitingForUser: false,
      consumedUserTurn,
    };
  }

  // 有“我”时队列是真正的环：跨过数组末尾继续，直到下一处“我”为止。
  for (let scanned = 0; scanned < sequence.length && sequence[cursor] !== GROUP_USER_REPLY_ID; scanned += 1) {
    speakerIds.push(sequence[cursor]);
    speakerIndexes.push(cursor);
    cursor = (cursor + 1) % sequence.length;
  }
  return {
    speakerIds,
    speakerIndexes,
    nextCursor: cursor,
    waitingForUser: sequence[cursor] === GROUP_USER_REPLY_ID,
    consumedUserTurn,
    ...(pendingBeforeUserCount == null ? {} : { pendingBeforeUserCount }),
  };
}

export function roomReplyMode(value: unknown): GroupReplyMode {
  return value === 'fixed' ? 'fixed' : 'random';
}

/**
 * Random rooms may let a busy subscription speaker sit out so the rest of the
 * room stays responsive. A fixed plan is an explicit promise, though: every
 * queued role must wait for its turn instead of being skipped by a transient
 * bridge-lane busy reading (especially the few milliseconds after the
 * previous fixed speaker finishes).
 */
export function shouldYieldBusyGroupSpeaker(mode: GroupReplyMode): boolean {
  return mode !== 'fixed';
}
