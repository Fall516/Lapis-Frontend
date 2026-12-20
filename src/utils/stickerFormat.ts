export { buildStickerContext, stickerLabel, stickerMarkup, stickerImageUrl, STICKER_FILE_RE, type Sticker, type StickerPart } from './stickerFormatShared.ts';
// 共享合同被编进前端；服务端测试核验此指纹，合同变更必须同步此文件以触发现有发布链构建。
export const STICKER_FORMAT_BUILD_KEY = '5b6d4b7a6240b5c8de8cb05be8a66f5dc740e5d2be11c02e288ccb67c44009cf';
import { splitStickerContent as splitPlain, type StickerPart } from './stickerFormatShared.ts';
import { vaultChatArtifacts } from './chatArtifacts.ts';

export function splitStickerContent(text: string): StickerPart[] {
  const vault = vaultChatArtifacts(text);
  const parts: StickerPart[] = [];
  let at = 0;
  for (const match of vault.text.matchAll(/(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g)) {
    parts.push(...splitPlain(vault.text.slice(at, match.index)), { type: 'text', text: match[0] });
    at = match.index + match[0].length;
  }
  parts.push(...splitPlain(vault.text.slice(at)));
  // Splitting never deletes tokens. Restore only tokens present in this fragment,
  // outside-in: later HTML vault entries may themselves contain earlier fence tokens.
  // The global recovery helper appends absent artifacts and is unsuitable for fragments.
  return parts.map((p) => p.type === 'text' ? {
    ...p,
    text: vault.entries.reduceRight((text, entry) => text.split(entry.token).join(entry.source), p.text),
  } : p);
}
