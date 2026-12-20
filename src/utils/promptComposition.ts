import { compositionSection, extendCompositionSection, type CompositionCategory, type CompositionItem, type CompositionSection, type PromptComposition } from '../../shared/promptComposition.mjs';
import type { DynamicTailAssembly } from './dynamicTailBudget';

const categoryById: Record<string, CompositionCategory> = {
  'link-sight': 'link', 'sticker-menu': 'sticker',
  'fishing-primer': 'activity', 'farming-primer': 'activity',
};

export function measureDynamicAssembly(assembly: DynamicTailAssembly, sticker: string): CompositionSection {
  const items: CompositionItem[] = assembly.items.flatMap((item) => item.components
    && item.components.reduce((sum, child) => sum + child.chars, 0) === item.chars
    ? item.components.map((child) => ({ ...child, source: item.source })) : [{
    id: item.id || `source-${item.source}`, source: item.source,
    category: categoryById[item.id || ''] || item.source, chars: item.chars,
  }]);
  const bodyChars = items.reduce((sum, item) => sum + item.chars, 0);
  const stickerSeparator = assembly.text && sticker ? 2 : 0;
  items.push({ id: 'sticker-menu', source: 'rules', category: 'sticker', chars: sticker.length });
  items.push({ id: 'dynamic-separators', source: 'other', category: 'separators', chars: assembly.text.length - bodyChars + stickerSeparator });
  return compositionSection(items, assembly.text.length + sticker.length + stickerSeparator);
}

export function deviceCompositionParts(smartHome: string, screenLock: string, directoryScope = '', sampling = '') {
  const nonempty = [smartHome, screenLock, directoryScope, sampling].filter(Boolean).length;
  return [
    { id: 'smart-home', category: 'smartHome' as const, chars: smartHome.length },
    { id: 'screen-lock', category: 'state' as const, chars: screenLock.length },
    ...(directoryScope ? [{ id: 'directory-scope', category: 'rules' as const, chars: directoryScope.length }] : []),
    ...(sampling ? [{ id: 'permission-sampling', category: 'state' as const, chars: sampling.length }] : []),
    { id: 'device-markers', category: 'rules' as const, chars: nonempty ? '【设备行动权限】\n\n【设备行动权限结束】'.length : 0 },
    { id: 'device-separators', category: 'separators' as const, chars: Math.max(0, nonempty - 1) * 2 },
  ];
}

export function measureCachedSystem(cache: { prompt: string; composition?: CompositionSection } | undefined, system: string): CompositionSection {
  if (cache?.composition && system.startsWith(cache.prompt)) {
    return extendCompositionSection(cache.composition, system.length, 'skill', 'search-capability')!;
  }
  return { complete: false, totalChars: system.length, chars: {}, items: [] };
}

/**
 * rawUserChars 是桥接从尾部切出的保护长度，含机器追加的心声提醒。报告里「原话」只算ta自己的字：
 * 提醒那一段改记到本轮内容的规则类，合计不变。这里不改保护长度本身。
 */
export function finishPromptComposition(rawUserChars: number, currentUserChars: number, dynamic: CompositionSection | undefined, system: CompositionSection, innerVoiceReminderChars = 0): PromptComposition {
  const reminder = Number.isSafeInteger(innerVoiceReminderChars) ? Math.min(Math.max(0, innerVoiceReminderChars), rawUserChars) : 0;
  const assembled = extendCompositionSection(dynamic, Math.max(0, currentUserChars - rawUserChars));
  return {
    v: 1, unit: 'utf16', stage: 'assembled', rawUserChars: rawUserChars - reminder,
    dynamic: reminder > 0 && assembled
      ? extendCompositionSection(assembled, assembled.totalChars + reminder, 'rules', 'inner-voice-reminder') : assembled,
    system,
  };
}
