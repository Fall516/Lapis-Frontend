import { useEffect, useMemo, useState } from 'react';
import { BookOpenText, RotateCcw, Save } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { invalidateRolePromptCache } from '../stores/chatStore';
import { syncRoleIdentityPrompts } from '../utils/autoWake';
import {
  IDENTITY_WORLDBOOK_FIELDS,
  buildCreativeRulesBlock,
  buildIdentityWorldbookBlock,
  cloneDefaultIdentityWorldbook,
  resolveIdentityWorldbook,
  type IdentityWorldbook,
  type IdentityWorldbookTextKey,
} from '../utils/identityWorldbook';
import { useSaveFlash } from '../utils/useSaveFlash';

const inputClass = 'w-full bg-white/65 dark:bg-white/10 backdrop-blur-md rounded-xl px-3 py-2 text-[12px] text-brown leading-relaxed border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors resize-y';
const COMMON_FIELDS: IdentityWorldbookTextKey[] = ['personalityCore', 'communicationStyle', 'boundariesAndForbidden'];

function Toggle({ on, set, label }: { on: boolean; set: (value: boolean) => void; label: string }) {
  return (
    <button type="button" onClick={() => set(!on)} className="flex items-center gap-2 text-left">
      <span className={`w-9 h-5 rounded-full relative transition-colors ${on ? 'bg-accent' : 'bg-cream-dark dark:bg-[#302b27]'}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${on ? 'translate-x-[18px]' : 'translate-x-0.5'}`} />
      </span>
      <span className="text-[11px] text-brown">{label}</span>
    </button>
  );
}

/**
 * 当前角色的身份世界书编辑器。默认在聊天右侧栏以一行收起；只有按保存才写 store、同步已有后台配置并
 * 失效一次稳定提示缓存，打字过程不会改 systemHash。
 */
export function IdentityWorldbookCard({ roleId: fixedRoleId }: { roleId?: string }) {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const userName = useAppStore((s) => s.userProfile.name);
  const updateRole = useAppStore((s) => s.updateRole);
  const [selectedRoleId, setSelectedRoleId] = useState(fixedRoleId || currentAiId);
  const roleId = fixedRoleId || selectedRoleId;
  const role = useMemo(() => roles.find((r) => r.id === roleId) || roles[0], [roles, roleId]);
  const [draft, setDraft] = useState<IdentityWorldbook>(() => resolveIdentityWorldbook(role?.identityWorldbook));
  const [expanded, setExpanded] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const { saved, flash, savedClass } = useSaveFlash();

  useEffect(() => {
    if (!fixedRoleId && !roles.some((r) => r.id === selectedRoleId) && roles[0]) setSelectedRoleId(roles[0].id);
  }, [fixedRoleId, roles, selectedRoleId]);

  useEffect(() => {
    setDraft(resolveIdentityWorldbook(role?.identityWorldbook));
    setMoreOpen(false);
  }, [role?.id, role?.identityWorldbook]);

  if (!role) return null;

  const previewRole = { ...role, identityWorldbook: draft };
  const stableChars = buildIdentityWorldbookBlock(previewRole, userName).length;
  const creativeChars = buildCreativeRulesBlock(previewRole, userName).length;
  const fieldByKey = new Map(IDENTITY_WORLDBOOK_FIELDS.map((field) => [field.key, field]));
  const setText = (key: IdentityWorldbookTextKey, value: string) => setDraft((state) => ({ ...state, [key]: value }));
  const save = () => {
    const next: IdentityWorldbook = { ...draft, schemaVersion: 1 };
    updateRole(role.id, { identityWorldbook: next });
    invalidateRolePromptCache(role.id, { preserveStableLayer: true });
    const savedRole = useAppStore.getState().roles.find((item) => item.id === role.id);
    if (savedRole) void syncRoleIdentityPrompts(savedRole);
    flash();
  };

  return (
    <div className="page-card p-3 space-y-3 w-full" style={{ borderRadius: '0.9rem' }}>
      <button type="button" onClick={() => setExpanded((value) => !value)} className="w-full flex items-center gap-2 text-left">
        <BookOpenText size={13} className="text-accent/60 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[11px] text-brown">身份与相处世界书</span>
          <span className="block text-[9px] text-brown-light/40 truncate">
            {draft.enabled ? `${draft.injectionMode === 'full' ? '完整' : '精简'} · 普通聊天约 ${stableChars} 字` : '已关闭 · 不注入'}
          </span>
        </span>
        <span className="text-[9px] text-brown-light/35">{expanded ? '收起⌃' : '编辑⌄'}</span>
      </button>

      {expanded && (<>
        {!fixedRoleId && (
          <select value={role.id} onChange={(event) => setSelectedRoleId(event.target.value)} className={inputClass}>
            {roles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        )}

        <div className="grid grid-cols-1 gap-2">
          <Toggle on={draft.enabled} set={(enabled) => setDraft((state) => ({ ...state, enabled }))} label="启用身份世界书" />
          <Toggle on={draft.creativeRulesEnabled} set={(creativeRulesEnabled) => setDraft((state) => ({ ...state, creativeRulesEnabled }))} label="创作/剧情命中时才带创作规则" />
        </div>

        <div className="space-y-1.5">
          <div className="text-[10px] text-brown-light/40">普通聊天注入量</div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-cream-dark/15 dark:bg-white/[0.04] p-1">
            {([
              ['compact', '精简（推荐）'],
              ['full', '完整（更费额）'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setDraft((state) => ({ ...state, injectionMode: mode }))}
                className={`rounded-lg px-2 py-2 text-[10px] transition ${draft.injectionMode === mode ? 'bg-accent/15 text-accent shadow-sm' : 'text-brown-light/55'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="text-[9px] leading-relaxed text-brown-light/40">
            精简模式只常驻一段短核心，再加你真正改过的分区；默认十段原文不会全塞。创作规则普通聊天为0字，只在本地命中创作/剧情，或进入小游戏、工作台时增加约{creativeChars}字，不调用额外模型判断。
          </div>
        </div>

        <div className={`space-y-3 ${draft.enabled ? '' : 'opacity-45'}`}>
          {COMMON_FIELDS.map((key) => {
            const field = fieldByKey.get(key)!;
            return (
              <label key={key} className="block space-y-1">
                <span className="text-[10px] text-brown">{field.label}</span>
                <textarea value={draft[key]} onChange={(event) => setText(key, event.target.value)} rows={2} className={inputClass} />
              </label>
            );
          })}
        </div>

        <button type="button" onClick={() => setMoreOpen((value) => !value)} className="w-full py-2 rounded-xl border border-cream-dark/25 dark:border-accent/10 text-[10px] text-brown-light/55">
          {moreOpen ? '收起更多细项⌃' : '更多细项：身份、关系、能力、创作规则…⌄'}
        </button>

        {moreOpen && (
          <div className="space-y-3">
            <div className="space-y-1">
              <div className="text-[10px] text-brown-light/40">稳定核心放在哪里</div>
              <select
                value={draft.injectionPosition}
                onChange={(event) => setDraft((state) => ({ ...state, injectionPosition: event.target.value as IdentityWorldbook['injectionPosition'] }))}
                className={inputClass}
              >
                <option value="before-memory">角色资料后、核心记忆前（推荐）</option>
                <option value="after-memory">核心记忆后</option>
              </select>
            </div>

            {IDENTITY_WORLDBOOK_FIELDS.filter((field) => !COMMON_FIELDS.includes(field.key)).map((field) => (
              <label key={field.key} className="block space-y-1">
                <span className="text-[10px] text-brown">{field.label}</span>
                <textarea value={draft[field.key]} onChange={(event) => setText(field.key, event.target.value)} rows={2} className={inputClass} />
              </label>
            ))}

            <label className={`block space-y-1 ${draft.creativeRulesEnabled ? '' : 'opacity-45'}`}>
              <span className="text-[10px] text-brown">创作规则（仅命中时）</span>
              <textarea value={draft.creativeRules} onChange={(event) => setDraft((state) => ({ ...state, creativeRules: event.target.value }))} rows={3} className={inputClass} />
            </label>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button type="button" onClick={() => setDraft(cloneDefaultIdentityWorldbook())} className="px-2.5 py-2 rounded-xl text-[10px] text-brown-light/55 border border-cream-dark/30 dark:border-accent/15 flex items-center gap-1">
            <RotateCcw size={11} /> 恢复省额默认
          </button>
          <button type="button" onClick={save} className={`ml-auto px-3 py-2 bg-accent text-white rounded-xl text-[10px] font-medium flex items-center gap-1 ${saved ? savedClass : ''}`}>
            <Save size={11} /> {saved ? '已保存 ✓' : '保存·下次生效'}
          </button>
        </div>
      </>)}
    </div>
  );
}
