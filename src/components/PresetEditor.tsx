import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Plus, ChevronDown, Copy } from 'lucide-react';
import { useAppStore, type Preset, type PresetPrompt } from '../stores/appStore';
import { DragList } from './DragList';
import { SearchField } from './SearchField';
import { SaveButton } from './SaveButton';
import { NumInput } from './NumInput';
import { getPresetInjectionStats, PRESET_STABLE_ABSOLUTE_MAX_CHARS } from '../utils/tavern';
import { Expl } from './Expl';

const ROLES: PresetPrompt['role'][] = ['system', 'user', 'assistant'];
const ROLE_LABEL: Record<string, string> = { system: '系统', user: '用户', assistant: '助手' };

// 基础提示词命名卡组(参考酒馆)：每张卡填对应内容，存成预设里固定 identifier 的提示词段。
const BASE_CARDS = [
  { id: 'base_persona', label: '用户身份' },
  { id: 'base_char', label: '角色设定' },
  { id: 'base_personality', label: '性格特点' },
  { id: 'base_scenario', label: '情景设定' },
  { id: 'base_newchat', label: '聊天开始' },
  { id: 'base_newgroup', label: '群聊开始' },
  { id: 'base_groupnudge', label: '群聊推进' },
  { id: 'base_continue', label: '继续推进' },
  { id: 'base_assistant', label: 'AI邦达' },
  { id: 'base_worldbook', label: '世界书' },
];

function uid() { return `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; }

export function PresetEditor({ preset, onClose }: { preset: Preset | 'new' | null; onClose: () => void }) {
  const addPreset = useAppStore((s) => s.addPreset);
  const updatePreset = useAppStore((s) => s.updatePreset);
  const deletePreset = useAppStore((s) => s.deletePreset);
  const isNew = preset === 'new';
  const base: Preset = (preset && preset !== 'new') ? preset : { id: '', name: '', prompts: [], promptOrder: [], params: {} };
  const [name, setName] = useState(base.name);
  const [prompts, setPrompts] = useState<PresetPrompt[]>(base.prompts.map((p) => ({ ...p })));
  const [order, setOrder] = useState<string[]>([...base.promptOrder]);
  const [params, setParams] = useState(base.params || {});
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [showBase, setShowBase] = useState(false);
  const baseContent = (id: string) => prompts.find((p) => p.identifier === id)?.content || '';
  const setBaseContent = (id: string, label: string, content: string) => {
    setPrompts((ps) => ps.find((p) => p.identifier === id) ? ps.map((p) => (p.identifier === id ? { ...p, content } : p)) : [...ps, { identifier: id, name: label, role: 'system' as const, content, marker: false }]);
    setOrder((o) => (o.includes(id) ? o : [...o, id]));
  };

  if (preset === null) return null;

  const enabled = (id: string) => order.includes(id);
  const toggle = (id: string) => setOrder((o) => o.includes(id) ? o.filter((x) => x !== id) : [...o, id]);
  const patch = (id: string, p: Partial<PresetPrompt>) => setPrompts((ps) => ps.map((x) => (x.identifier === id ? { ...x, ...p } : x)));
  const addPrompt = () => { const id = uid(); setPrompts((ps) => [...ps, { identifier: id, name: '新提示词', role: 'system', content: '', marker: false }]); setOrder((o) => [...o, id]); setOpenId(id); };
  const delPrompt = (id: string) => { setPrompts((ps) => ps.filter((x) => x.identifier !== id)); setOrder((o) => o.filter((x) => x !== id)); };
  const copyPrompt = (p: PresetPrompt) => { const id = uid(); setPrompts((ps) => [...ps, { ...p, identifier: id, marker: false, name: (p.name || '提示词') + ' 副本' }]); setOrder((o) => [...o, id]); };
  const Sw = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
    <button onClick={onClick} className={`w-8 h-[18px] rounded-full shrink-0 relative transition-colors ${on ? 'bg-accent' : 'bg-brown-light/25'}`}><span className={`absolute top-0.5 w-[14px] h-[14px] rounded-full bg-white transition-all ${on ? 'left-[15px]' : 'left-0.5'}`} /></button>
  );

  const save = () => {
    const data = { name: name.trim() || '未命名预设', prompts, promptOrder: order, params };
    if (isNew) addPreset(data); else updatePreset(base.id, data);
    onClose();
  };
  const inputCls = 'w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40';
  const shown = prompts.filter((p) => !p.identifier.startsWith('base_') && (!q || (p.name || '').includes(q) || (p.content || '').includes(q)));
  const injectionStats = getPresetInjectionStats({ ...base, prompts, promptOrder: order, params });
  // 拖动排序：只重排"当前显示的这些段"占用的槽位，base_ 段和被搜索过滤掉的段位置不变；
  // 同时把启用顺序(order)也按新序列刷新，让实际拼接顺序跟着显示顺序走。
  const reorderShown = (nextShown: PresetPrompt[]) => {
    const shownIds = new Set(shown.map((p) => p.identifier));
    let k = 0;
    const nextPrompts = prompts.map((p) => (shownIds.has(p.identifier) ? nextShown[k++] : p));
    setPrompts(nextPrompts);
    setOrder(nextPrompts.map((p) => p.identifier).filter((id) => order.includes(id)));
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pgy-overlay" onClick={onClose}>
      <div className="relative w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl overflow-hidden modal-sheet backdrop-blur-xl border modal-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 pb-2 shrink-0 border-b border-cream-dark/10 dark:border-accent/10">
          <div className="text-sm font-medium text-brown">{isNew ? '新建预设' : '编辑预设'}</div>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70" aria-label="关闭预设编辑"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto p-4 space-y-3">

        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="预设名称" className={inputCls} />

        <div className="rounded-xl bg-accent/8 px-3 py-2.5 space-y-2">
          <div className="flex items-center gap-2">
            <div className="flex-1 min-w-0">
              <div className="text-[11px] text-brown">稳定提示词预算</div>
              <div className="text-[10px] text-brown-light/45 truncate">
                实际 {injectionStats.chars} / 已启用 {injectionStats.fullChars} 字
                {injectionStats.omittedParts ? ` · ${injectionStats.omittedParts}段未注入` : ''}
              </div>
            </div>
            <NumInput
              value={params.prompt_max_chars ?? injectionStats.maxChars}
              onNum={(value) => setParams((p) => ({ ...p, prompt_max_chars: Math.round(value) }))}
              min={1000}
              max={PRESET_STABLE_ABSOLUTE_MAX_CHARS}
              step={500}
              aria-label="稳定提示词预算"
              className={`${inputCls} w-24 shrink-0`}
            />
          </div>
          {/* 七八〇批：说明收进可折叠；一〇二六批随缺省预算口径更新文案（未填=已启用段全注入）；
              一〇二七批：封顶 30000→60000（真实 Tavo 预设启用正文约 4.7 万字，旧顶截掉对话后输出要求） */}
          <Expl text="不填时全部已启用段都注入（至多60000字）；也可在1000～60000间自定上限。只裁发送给AI的副本，不删原文；保存或切换后更新一次稳定前缀，之后继续复用缓存。" />
        </div>

        {/* 生成参数 */}
        <div className="flex gap-2">
          {([['temperature', '温度（真生效·角色设了听角色的）'], ['max_tokens', '最大tokens（真生效）']] as const).map(([k, l]) => (
            <div key={k} className="flex-1">
              <div className="text-[10px] text-brown-light/45 mb-0.5">{l}</div>
              <input value={(params as any)[k] ?? ''} onChange={(e) => setParams((p) => ({ ...p, [k]: e.target.value === '' ? undefined : Number(e.target.value) }))} inputMode="decimal" placeholder="默认" className={inputCls} />
            </div>
          ))}
        </div>
        <Expl text="最大tokens是单次生成上限，推理模型的思考也会占用。若出现只有思考、没有正文或代码被截断，可提高此值；DeepSeek推理可先试8192，更高上限可能增加消耗。保存后请确认角色或群聊选用了这份预设。" />
        <Expl className="-mt-1" text="启用且有内容的段会按顺序进入稳定系统提示；相同正文自动去重，占位锚点由系统另填。角色自己设了温度时优先听角色，这里只兜底；Claude 官方订阅不支持的采样参数会自动忽略。" />

        <button onClick={() => setShowBase(!showBase)} className="w-full flex items-center justify-between bg-cream-dark/12 dark:bg-[#1c1a17] rounded-xl px-3 py-2.5 text-[13px] text-brown">
          基础提示词 <ChevronDown size={14} className={`text-brown-light/40 transition-transform ${showBase ? 'rotate-180' : ''}`} />
        </button>
        {showBase && (
          <div className="space-y-2 pl-1">
            {BASE_CARDS.map((c) => (
              <div key={c.id}>
                <div className="text-[11px] text-brown-light/50 mb-0.5">{c.label}</div>
                <textarea value={baseContent(c.id)} onChange={(e) => setBaseContent(c.id, c.label, e.target.value)} rows={2} placeholder={`填写${c.label}（留空不注入）`} className={`${inputCls} resize-none`} />
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2">
          <SearchField size="sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索提示词" onClear={() => setQ('')} clearLabel="清空提示词搜索" className="flex-1" />
          <button onClick={addPrompt} className="min-h-[34px] px-3 py-1.5 rounded-full bg-accent/10 text-accent text-[12px] flex items-center gap-1"><Plus size={13} /> 添加</button>
        </div>

        {shown.length > 1 && !q && <div className="text-[10px] text-brown-light/30 text-center">长按拖动可调整顺序</div>}
        <DragList items={shown} keyOf={(p) => p.identifier} onReorder={reorderShown} className="space-y-2" renderItem={(p) => (
            <div className="rounded-xl border border-cream-dark/15 dark:border-accent/10 overflow-hidden">
              <div className="flex items-center gap-2 px-3 py-2">
                <button onClick={() => setOpenId(openId === p.identifier ? null : p.identifier)} className="flex-1 text-left min-w-0">
                  <div className="text-[13px] text-brown truncate">{p.name || p.identifier}{p.marker && <span className="text-[10px] text-amber/70 ml-1">锚点</span>}</div>
                  {!p.marker && p.content && openId !== p.identifier && <div className="text-[10px] text-brown-light/40 truncate mt-0.5">{p.content.slice(0, 50)}</div>}
                </button>
                <span className="text-[10px] text-brown-light/40 shrink-0">{ROLE_LABEL[p.role || 'system']}</span>
                <button onClick={() => copyPrompt(p)} className="p-1 text-brown-light/30 hover:text-accent shrink-0"><Copy size={13} /></button>
                <button onClick={() => { delPrompt(p.identifier); setOpenId(null); }} className="p-1 text-brown-light/30 hover:text-rose-warm shrink-0"><Trash2 size={13} /></button>
                <Sw on={enabled(p.identifier)} onClick={() => toggle(p.identifier)} />
                <button onClick={() => setOpenId(openId === p.identifier ? null : p.identifier)} className="shrink-0"><ChevronDown size={14} className={`text-brown-light/30 transition-transform ${openId === p.identifier ? 'rotate-180' : ''}`} /></button>
              </div>
              {openId === p.identifier && (
                <div className="px-3 pb-3 space-y-2 border-t border-cream-dark/10">
                  <input value={p.name || ''} onChange={(e) => patch(p.identifier, { name: e.target.value })} placeholder="提示词名称" className={inputCls} />
                  <div className="flex gap-1.5">
                    {ROLES.map((r) => (
                      <button key={r} onClick={() => patch(p.identifier, { role: r })} className={`flex-1 py-1.5 rounded-lg text-[12px] ${p.role === r ? 'bg-accent/15 text-accent' : 'bg-cream-dark/15 text-brown-light/50'}`}>{ROLE_LABEL[r!]}</button>
                    ))}
                  </div>
                  <textarea value={p.content || ''} onChange={(e) => patch(p.identifier, { content: e.target.value })} placeholder={p.marker ? '占位锚点：留空则由系统填入(人设/世界书等)' : '提示词内容'} rows={4} className={`${inputCls} resize-none`} />
                </div>
              )}
            </div>
          )} />
          {!prompts.length && <div className="text-[11px] text-brown-light/30 text-center py-4">还没有提示词，点「添加」</div>}

        </div>
        <div className="flex gap-2 p-4 pt-2 shrink-0 border-t border-cream-dark/10 dark:border-accent/10">
          {!isNew && <button onClick={() => { deletePreset(base.id); onClose(); }} className="px-3 py-2.5 rounded-xl bg-rose-warm/10 text-rose-warm/80 text-[13px] flex items-center gap-1"><Trash2 size={14} /> 删预设</button>}
          <SaveButton onSave={save} className="flex-1 py-2.5 rounded-xl bg-accent text-white text-[13px] font-medium" />
        </div>
      </div>
    </div>,
    document.body,
  );
}
