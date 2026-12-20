import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Plus, ChevronDown, Copy } from 'lucide-react';
import { useAppStore, type RegexScript, type RegexEntry } from '../stores/appStore';
import { DragList } from './DragList';
import { SaveButton } from './SaveButton';
import { Expl } from './Expl';

const blankEntry = (): RegexEntry => ({ name: '新正则', findRegex: '', replaceString: '', placement: [1, 2], minDepth: null, maxDepth: null, disabled: false });

// 正则「组」编辑器：改组名 + 增删改组里的多个正则条目。每条目右侧动作行(复制/删除+右开关)。
export function RegexEditor({ script, onClose }: { script: RegexScript | 'new' | null; onClose: () => void }) {
  const addRegexScript = useAppStore((s) => s.addRegexScript);
  const updateRegexScript = useAppStore((s) => s.updateRegexScript);
  const deleteRegexScript = useAppStore((s) => s.deleteRegexScript);
  const isNew = script === 'new';
  const base: RegexScript = (script && script !== 'new') ? script : { id: '', name: '', entries: [blankEntry()] };
  const [name, setName] = useState(base.name);
  const [entries, setEntries] = useState<RegexEntry[]>(base.entries.map((e) => ({ ...e })));
  const [openIdx, setOpenIdx] = useState<number | null>(base.entries.length === 1 ? 0 : null);

  if (script === null) return null;

  const patch = (i: number, p: Partial<RegexEntry>) => setEntries((es) => es.map((e, idx) => (idx === i ? { ...e, ...p } : e)));
  const togPlace = (i: number, pl: number) => { const cur = entries[i].placement || []; patch(i, { placement: cur.includes(pl) ? cur.filter((x) => x !== pl) : [...cur, pl] }); };
  const save = () => {
    const data = { name: name.trim() || '未命名正则组', entries };
    if (isNew) addRegexScript(data); else updateRegexScript(base.id, data);
    onClose();
  };
  const inputCls = 'w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40';

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pgy-overlay" onClick={onClose}>
      <div className="relative w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl overflow-hidden modal-sheet backdrop-blur-xl border modal-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 pb-2 shrink-0 border-b border-cream-dark/10 dark:border-accent/10">
          <div className="text-sm font-medium text-brown">{isNew ? '新建正则组' : '编辑正则组'}</div>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70" aria-label="关闭正则编辑"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto p-4 space-y-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="正则组名称" className={inputCls} />
          {/* 七八〇批：原理说明收进可折叠，文案未改 */}
          <Expl summary="正则的作用范围" text="正则只在本机改“发给AI的输入副本”或“AI返回的显示文本”，提示词占用始终为0；不会改聊天原文，也不会触发systemHash更新。" />

          <div className="text-[11px] text-brown-light/45 flex items-center justify-between">
            <span>正则条目（{entries.length}）</span>
            <button onClick={() => { setEntries((es) => [...es, blankEntry()]); setOpenIdx(entries.length); }} className="flex items-center gap-1 text-accent"><Plus size={13} /> 添加</button>
          </div>

          {entries.length > 1 && <div className="text-[10px] text-brown-light/30 text-center">长按条目拖动可调整顺序</div>}
          <DragList items={entries} keyOf={(_, i) => `rgx-e-${i}`} onReorder={(next) => { setEntries(next); setOpenIdx(null); }} className="space-y-2" renderItem={(e, i) => (
              <div className="rounded-xl border border-cream-dark/15 dark:border-accent/10 overflow-hidden">
                <div className="w-full flex items-center gap-1.5 px-3 py-2">
                  <button onClick={() => setOpenIdx(openIdx === i ? null : i)} className="flex-1 text-left text-[13px] text-brown truncate min-w-0">{e.name || '未命名正则'}</button>
                  <button onClick={() => setEntries((es) => [...es, { ...es[i] }])} className="p-1 text-brown-light/30 hover:text-accent shrink-0"><Copy size={13} /></button>
                  <button onClick={() => { setEntries((es) => es.filter((_, idx) => idx !== i)); setOpenIdx(null); }} className="p-1 text-brown-light/30 hover:text-rose-warm shrink-0"><Trash2 size={13} /></button>
                  <button onClick={() => patch(i, { disabled: !e.disabled })} className={`w-8 h-[18px] rounded-full shrink-0 relative transition-colors ${!e.disabled ? 'bg-accent' : 'bg-brown-light/25'}`}><span className={`absolute top-0.5 w-[14px] h-[14px] rounded-full bg-white transition-all ${!e.disabled ? 'left-[15px]' : 'left-0.5'}`} /></button>
                  <button onClick={() => setOpenIdx(openIdx === i ? null : i)} className="shrink-0"><ChevronDown size={14} className={`text-brown-light/30 transition-transform ${openIdx === i ? 'rotate-180' : ''}`} /></button>
                </div>
                {openIdx === i && (
                  <div className="px-3 pb-3 space-y-2 border-t border-cream-dark/10">
                    <input value={e.name || ''} onChange={(ev) => patch(i, { name: ev.target.value })} placeholder="正则名称" className={inputCls} />
                    <textarea value={e.findRegex} onChange={(ev) => patch(i, { findRegex: ev.target.value })} placeholder="正则表达式 /pattern/flags" rows={2} className={`${inputCls} font-mono text-[12px] resize-none break-all`} autoCapitalize="none" spellCheck={false} />
                    <textarea value={e.replaceString} onChange={(ev) => patch(i, { replaceString: ev.target.value })} placeholder="替换内容（支持 $1 / {{match}}，留空=删除匹配内容）" rows={3} className={`${inputCls} font-mono text-[12px] resize-none`} />
                    <div>
                      <div className="text-[10px] text-brown-light/45 mb-1">作用范围</div>
                      <div className="flex gap-2">
                        {[{ p: 1, l: '用户输入' }, { p: 2, l: 'AI输出' }].map(({ p, l }) => (
                          <button key={p} onClick={() => togPlace(i, p)} className={`flex-1 py-1.5 rounded-lg text-[12px] ${e.placement.includes(p) ? 'bg-accent/15 text-accent' : 'bg-cream-dark/15 text-brown-light/50'}`}>{e.placement.includes(p) ? '✓ ' : ''}{l}</button>
                        ))}
                      </div>
                    </div>
                    <div className="flex gap-2 items-center">
                      <div className="text-[10px] text-brown-light/45 shrink-0">深度</div>
                      <input value={e.minDepth ?? ''} onChange={(ev) => patch(i, { minDepth: ev.target.value === '' ? null : Number(ev.target.value) })} placeholder="最小" inputMode="numeric" className={inputCls} />
                      <span className="text-brown-light/30">~</span>
                      <input value={e.maxDepth ?? ''} onChange={(ev) => patch(i, { maxDepth: ev.target.value === '' ? null : Number(ev.target.value) })} placeholder="最大" inputMode="numeric" className={inputCls} />
                    </div>
                    <div className="text-[10px] text-brown-light/35">酒馆深度：0=最新一条，1=上一条；这里只决定正则显示/发送到哪些历史层，不会复制或额外保留上一层正文。</div>
                  </div>
                )}
              </div>
          )} />
          {!entries.length && <div className="text-[11px] text-brown-light/30 text-center py-4">还没有正则条目，点上面「添加」</div>}
        </div>
        <div className="flex gap-2 p-4 pt-2 shrink-0 border-t border-cream-dark/10 dark:border-accent/10">
          {!isNew && <button onClick={() => { deleteRegexScript(base.id); onClose(); }} className="px-3 py-2.5 rounded-xl bg-rose-warm/10 text-rose-warm/80 text-[13px] flex items-center gap-1"><Trash2 size={14} /> 删除组</button>}
          <SaveButton onSave={save} className="flex-1 py-2.5 rounded-xl bg-accent text-white text-[13px] font-medium" />
        </div>
      </div>
    </div>,
    document.body,
  );
}
