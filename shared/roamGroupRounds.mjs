export const MAX_AUTONOMOUS_GROUP_ROUNDS = 12;
export function autonomousGroupRounds(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(1, Math.min(MAX_AUTONOMOUS_GROUP_ROUNDS, Math.floor(value))) : 3;
}
