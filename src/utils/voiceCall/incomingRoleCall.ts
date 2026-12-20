// 角色主动发起语音通话客户端协调层（对接服务端 roleCallInvites1107 + 聊天内 [发起通话:开场白]）
import { create } from 'zustand';
import type { CallInvite } from '../../components/chat/VoiceCallOverlay.tsx';

export const ROLE_CALL_ENVELOPE_PREFIX = '\u2063PGY_ROLE_CALL_V1:';

export type DecodedRoleCallEnvelope =
  | { v: 1; kind: 'ring'; id: string; fromAiId: string; text: string; createdAt: string; ringUntil: string; revision: number }
  | { v: 1; kind: 'missed' | 'declined'; id: string; fromAiId: string; text: string; createdAt: string; closedAt: string; messageId: string };

export function decodeRoleCallEnvelopeClient(raw: unknown): DecodedRoleCallEnvelope | null {
  const text = String(raw ?? '');
  if (!text.startsWith(ROLE_CALL_ENVELOPE_PREFIX)) return null;
  try {
    const body = text.slice(ROLE_CALL_ENVELOPE_PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const padded = body + '='.repeat((4 - (body.length % 4)) % 4);
    const bytes = Uint8Array.from(atob(padded), (ch) => ch.charCodeAt(0));
    const j = JSON.parse(new TextDecoder().decode(bytes));
    if (!j || j.v !== 1 || typeof j.id !== 'string' || typeof j.fromAiId !== 'string' || typeof j.text !== 'string') return null;
    if (j.kind === 'ring' && typeof j.createdAt === 'string' && typeof j.ringUntil === 'string' && Number.isInteger(j.revision)) {
      return j as DecodedRoleCallEnvelope;
    }
    if ((j.kind === 'missed' || j.kind === 'declined') && typeof j.messageId === 'string') {
      return j as DecodedRoleCallEnvelope;
    }
    return null;
  } catch {
    return null;
  }
}

const CALL_DEVICE_ID_KEY = 'pgy-call-device-id-v1';
export function getCallDeviceId(): string {
  try {
    const existing = localStorage.getItem(CALL_DEVICE_ID_KEY);
    if (existing && /^[A-Za-z0-9._:-]{8,120}$/.test(existing)) return existing;
    const created = 'dev-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
    localStorage.setItem(CALL_DEVICE_ID_KEY, created);
    return created;
  } catch {
    return 'dev-ephemeral-client01';
  }
}

export interface ExtendedCallInvite extends CallInvite {
  localOnly?: boolean;
}

interface IncomingCallState {
  invite: ExtendedCallInvite | null;
  answered: boolean;
  ring: (invite: ExtendedCallInvite) => void;
  markAnswered: (id: string) => void;
  clear: (id?: string) => void;
}

const seenInviteIds = new Set<string>();
let ringExpiryTimer: ReturnType<typeof setTimeout> | null = null;

export const useIncomingRoleCall = create<IncomingCallState>((set, get) => ({
  invite: null,
  answered: false,
  ring: (invite) => {
    if (!invite?.id || seenInviteIds.has(invite.id)) return;
    const now = Date.now();
    if (invite.ringUntil <= now) return;
    const cur = get().invite;
    if (cur && (get().answered || cur.ringUntil > now)) return;
    seenInviteIds.add(invite.id);
    if (seenInviteIds.size > 200) seenInviteIds.delete(seenInviteIds.values().next().value!);
    if (ringExpiryTimer) { clearTimeout(ringExpiryTimer); ringExpiryTimer = null; }
    set({ invite, answered: false });
    const ttlMs = Math.min(90_000, Math.max(1000, invite.ringUntil - now));
    ringExpiryTimer = setTimeout(() => {
      const st = get();
      if (st.invite?.id === invite.id && !st.answered) {
        st.clear(invite.id);
      }
    }, ttlMs);
    (ringExpiryTimer as any)?.unref?.();
  },
  markAnswered: (id) => {
    const cur = get().invite;
    if (!cur || cur.id !== id) return;
    if (ringExpiryTimer) { clearTimeout(ringExpiryTimer); ringExpiryTimer = null; }
    set({ answered: true });
  },
  clear: (id) => {
    const cur = get().invite;
    if (!cur) return;
    if (!id || cur.id === id) {
      if (ringExpiryTimer) { clearTimeout(ringExpiryTimer); ringExpiryTimer = null; }
      set({ invite: null, answered: false });
    }
  },
}));

export function emitIncomingRoleCall(invite: ExtendedCallInvite): void {
  useIncomingRoleCall.getState().ring(invite);
}

export function triggerLocalRoleCall(fromAiId: string, openingText: string, idSeed?: string): void {
  const clean = String(openingText || '').trim() || '想听听你的声音，接一下电话好不好？';
  const now = Date.now();
  const safeSeed = String(idSeed || now).replace(/[^A-Za-z0-9._:-]/g, '_').slice(0, 80);
  emitIncomingRoleCall({
    id: `local-call-${safeSeed}`,
    fromAiId,
    text: clean,
    createdAt: now,
    ringUntil: now + 75_000,
    revision: 1,
    localOnly: true,
  });
}

function authHeaders(): Record<string, string> {
  const key = (() => { try { return typeof localStorage !== 'undefined' ? (localStorage.getItem('peek-key') || '').trim() : ''; } catch { return ''; } })();
  return key ? { 'x-app-key': key, 'Content-Type': 'application/json' } : { 'Content-Type': 'application/json' };
}

export async function answerIncomingRoleCall(invite: ExtendedCallInvite): Promise<'accepted' | 'conflict' | 'late'> {
  if (invite.localOnly) {
    useIncomingRoleCall.getState().markAnswered(invite.id);
    return 'accepted';
  }
  try {
    const resp = await fetch('/api/role-call/answer', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ id: invite.id, revision: invite.revision, deviceId: getCallDeviceId() }),
    });
    const data = await resp.json().catch(() => ({}));
    if (data?.outcome === 'accepted') {
      useIncomingRoleCall.getState().markAnswered(invite.id);
      return 'accepted';
    }
    if (data?.outcome === 'conflict') return 'conflict';
    return 'late';
  } catch {
    return 'late';
  }
}

export async function declineIncomingRoleCall(invite: ExtendedCallInvite): Promise<void> {
  useIncomingRoleCall.getState().clear(invite.id);
  if (invite.localOnly) return;
  try {
    await fetch('/api/role-call/decline', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ id: invite.id, revision: invite.revision, deviceId: getCallDeviceId() }),
    });
  } catch { /* degraded sweep on server handles fallback */ }
}

export async function pollRingingRoleCall(aiId: string): Promise<void> {
  if (!aiId) return;
  try {
    const key = (() => { try { return typeof localStorage !== 'undefined' ? (localStorage.getItem('peek-key') || '').trim() : ''; } catch { return ''; } })();
    const resp = await fetch(`/api/role-call/ringing?aiId=${encodeURIComponent(aiId)}`, {
      cache: 'no-store',
      headers: key ? { 'x-app-key': key } : undefined,
    });
    if (!resp.ok) return;
    const data = await resp.json().catch(() => null);
    const inv = data?.invite;
    if (inv && inv.state === 'ringing') {
      const createdAt = Date.parse(inv.createdAt) || Date.now();
      const ringUntil = Date.parse(inv.ringUntil) || (createdAt + 75_000);
      emitIncomingRoleCall({
        id: inv.id,
        fromAiId: inv.aiId,
        text: inv.opening,
        createdAt,
        ringUntil,
        revision: inv.revision || 1,
      });
    }
  } catch { /* ignore offline */ }
}
