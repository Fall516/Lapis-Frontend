import type { RotationProfileName } from './conversationModes.mjs';
export interface PhysicalRotationReceipt {
  readonly v: 1;
  readonly channel: 'claude' | 'gpt';
  readonly roleId: string;
  readonly requestId: string;
  readonly conversationKey: string;
  readonly profile: RotationProfileName;
  readonly purpose: string;
  readonly sourceSession: string;
  readonly targetSession: string;
}
export function normalizePhysicalRotationReceipt(value: unknown): PhysicalRotationReceipt | null;
export function matchPhysicalRotationReceipt(value: unknown, expected: Record<string, unknown>): PhysicalRotationReceipt | null;
export function physicalRotationReplyReceipt(event: unknown, origin: unknown): PhysicalRotationReceipt | null;
