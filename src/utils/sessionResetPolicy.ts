export function userInitiatedSessionReset(data: unknown): boolean {
  return typeof data === 'object'
    && data !== null
    && (data as { _userInitiated?: unknown })._userInitiated === true;
}
