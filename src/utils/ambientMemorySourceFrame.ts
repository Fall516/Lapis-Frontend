import { sha256 } from 'js-sha256';
import { ambientMemorySpan, AMBIENT_MEMORY_START, frameAmbientMemory } from '../../shared/ambientMemoryFrame.mjs';
import type { AmbientMemorySource } from './memoryService';

export type AmbientMemoryFrameSource = AmbientMemorySource & { start: number };
export type AmbientMemorySourceFrame = {
  v: 2;
  roleId: string;
  frameHash: string;
  frameChars: number;
  entries: AmbientMemoryFrameSource[];
};
type Entry = { text: string; original?: string; source?: AmbientMemorySource };

/** Render exactly once and measure offsets while appending complete entries.
 * Source facts remain separate from proof of physical delivery. Unknown rows
 * retain all their text, and may never borrow another row's source descriptor. */
export function buildAmbientMemorySourceFrame(roleId: string, header: string, entries: Entry[]): {
  text: string;
  metadata?: AmbientMemorySourceFrame;
} {
  let body = header;
  const sources: AmbientMemoryFrameSource[] = [];
  for (const [index, entry] of entries.entries()) {
    if (index) body += '\n';
    const start = AMBIENT_MEMORY_START.length + 1 + body.length;
    body += entry.text;
    const source = entry.source, original = entry.original;
    if (!source || typeof original !== 'string' || source.roleId !== roleId
      || source.namespace !== 'role-memory:legacy-id' || !/^[1-9]\d{0,19}$/.test(source.rowId)
      || typeof source.sourceRef !== 'string' || source.sourceRef.length > 1024
      || !/^[a-f0-9]{64}$/.test(source.sourceHash) || !/^[a-f0-9]{64}$/.test(source.renderHash)
      || source.chars !== original.length || source.renderHash !== sha256(original)
      // Only these existing wrappers preserve the complete selected rendering.
      || entry.text !== `- ${original}` && entry.text !== `- [时间不详的旧记] ${original}`) continue;
    sources.push({ ...source, start, chars: entry.text.length, renderHash: sha256(entry.text) });
  }
  const text = frameAmbientMemory(body);
  const span = ambientMemorySpan(text + '\nX', 1);
  // A selected but unknown original must remain distinguishable from a legacy
  // caller with no provenance protocol. Empty entries can never grant reuse.
  if (!span || span.start !== 0 || span.chars !== text.length) return { text };
  return { text, metadata: { v: 2, roleId, frameHash: sha256(text), frameChars: text.length, entries: sources } };
}

/** Bind to the actual selected final dynamic text after evidence reordering.
 * This reads validated frame markers, never guesses a range by matching prose. */
export function selectedAmbientMemorySourceFrame(text: string, metadata?: AmbientMemorySourceFrame): AmbientMemorySourceFrame | undefined {
  if (!metadata) return undefined;
  const span = ambientMemorySpan(text + '\nX', 1);
  if (!span) return undefined;
  const frameHash = sha256(text.slice(span.start, span.start + span.chars));
  if (span.chars !== metadata.frameChars || frameHash !== metadata.frameHash) {
    return { v: 2, roleId: metadata.roleId, frameHash, frameChars: span.chars, entries: [] };
  }
  return metadata;
}
