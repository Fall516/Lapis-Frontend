import { isRotationProfileName } from './conversationModes.mjs';
const limits = { roleId: 64, requestId: 120, conversationKey: 4096, purpose: 64 };
const validIdentity = (value, limit) => typeof value === 'string' && value.length > 0
  && value.length <= limit && value.trim().length > 0 && !/[\u0000-\u001f\u007f]/.test(value);

export function normalizePhysicalRotationReceipt(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || value.v !== 1
    || !['claude', 'gpt'].includes(value.channel) || !isRotationProfileName(value.profile)
    || !Object.entries(limits).every(([key, limit]) => validIdentity(value[key], limit))
    || typeof value.sourceSession !== 'string' || !/^[a-f0-9]{64}$/.test(value.sourceSession)
    || typeof value.targetSession !== 'string' || !/^[a-f0-9]{64}$/.test(value.targetSession)
    || value.sourceSession === value.targetSession) return null;
  return Object.freeze({ v: 1, channel: value.channel, roleId: value.roleId, requestId: value.requestId,
    conversationKey: value.conversationKey, profile: value.profile, purpose: value.purpose,
    sourceSession: value.sourceSession, targetSession: value.targetSession });
}

export function matchPhysicalRotationReceipt(value, expected) {
  const receipt = normalizePhysicalRotationReceipt(value);
  if (!receipt || !expected || !Object.entries(expected).every(([key, value]) =>
    Object.hasOwn(receipt, key) && typeof value === 'string' && value.length > 0 && receipt[key] === value)) return null;
  return receipt;
}

export function physicalRotationReplyReceipt(event, origin) {
  if (event?.type !== 'result' || event.finish_reason !== 'stop' || event.screenLockComplete !== true
    || typeof event.result !== 'string' || !event.result.trim() || event.streamSafety?.stopped === true) return null;
  return matchPhysicalRotationReceipt(event.physicalRotationReceipt, {
    channel: origin?.channel, roleId: origin?.aiId, requestId: origin?.requestId, conversationKey: origin?.conversationKey,
  });
}
