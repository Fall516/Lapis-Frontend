// Diagnostic evidence only. Requested selections and current sessionModel are
// never proof of the model that handled an earlier provider call.
// Symbol values are deliberately omitted by JSON persistence: after a process
// restart the first provider call must establish fresh adjacency evidence.
const claudeModelEvidenceEpoch = Symbol('claude-model-evidence-epoch');

export function claudeActualModel(value) {
  return typeof value === 'string' && /^claude-[a-z0-9][a-z0-9._:-]{0,119}$/i.test(value) ? value : '';
}

export function claudeRequestedModel(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9._:\[\]/-]{0,119}$/i.test(value) ? value : '';
}

export function settleClaudeModelEvidence(records, sessionId, requestedModel, actualModel, succeeded, publishRecord = (row, patch) => Object.assign(row, patch)) {
  const actual = claudeActualModel(actualModel);
  const matches = sessionId ? [...records.values()].filter(row => row?.sessionId === sessionId) : [];
  const record = matches.length === 1 ? matches[0] : null;
  const previous = succeeded && actual && record?.lastActualModelEpoch === claudeModelEvidenceEpoch
    && record.lastActualModelSessionId === sessionId
    ? claudeActualModel(record.lastActualModel) : '';
  // Failed/unknown/mixed-model calls break adjacency. Never skip over them to
  // attribute a later miss to an older successful model.
  for (const row of matches) {
    publishRecord(row, { lastActualModel: succeeded ? actual : '',
      lastActualModelSessionId: sessionId, lastActualModelEpoch: claudeModelEvidenceEpoch });
  }
  return {
    ...(claudeRequestedModel(requestedModel) ? { requestedModel: claudeRequestedModel(requestedModel) } : {}),
    ...(actual ? { actualModel: actual, actualModelSource: 'cli-message', actualModelEpoch: claudeModelEvidenceEpoch } : {}),
    ...(previous ? { previousActualModel: previous } : {}),
  };
}

export function hasClaudeModelChangeEvidence(turn = {}) {
  const actual = claudeActualModel(turn.actualModel);
  const previous = claudeActualModel(turn.previousActualModel);
  return turn.kind === 'resume' && turn.status === 'succeeded'
    && turn.usageKnown === true && turn.usageComplete === true
    && turn.actualModelSource === 'cli-message' && !!actual && !!previous && actual !== previous;
}
