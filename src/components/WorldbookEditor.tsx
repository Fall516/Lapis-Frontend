import { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Trash2, Plus, ChevronDown, Copy } from 'lucide-react';
import { useAppStore, type Worldbook, type WorldbookEntry } from '../stores/appStore';
import { DragList } from './DragList';
import { SaveButton } from './SaveButton';
import { Expl } from './Expl';
import { NumInput } from './NumInput';

const POSITIONS = [
  { v: 0, l: '↑Char（稳定层·角色定义前）' },
  { v: 1, l: '↓Char（稳定层·角色定义后）' },
  { v: 4, l: '@Depth（缓存安全动态尾）' },
];

const blankEntry = (): WorldbookEntry => ({
  keys: [], secondaryKeys: [], content: '', constant: false, position: 0,
  depth: 4, order: 100, probability: 100, selective: true, disabled: false, comment: '',
});

export function WorldbookEditor({ book, onClose }: { book: Worldbook | 'new' | null; onClose: () => void }) {
  const addWorldbook = useAppStore((s) => s.addWorldbook);
  const updateWorldbook = useAppStore((s) => s.updateWorldbook);
  const deleteWorldbook = useAppStore((s) => s.deleteWorldbook);
  const isNew = book === 'new';
  const base: Worldbook = (book && book !== 'new') ? book : { id: '', name: '', entries: [] };
  const [name, setName] = useState(base.name);
  const [entries, setEntries] = useState<WorldbookEntry[]>(base.entries.map((e) => ({ ...e })));
  const [openIdx, setOpenIdx] = useState<number | null>(null);

  if (book === null) return null;

  const patch = (i: number, p: Partial<WorldbookEntry>) => setEntries((es) => es.map((e, idx) => (idx === i ? { ...e, ...p } : e)));
  const save = () => {
    const data = { name: name.trim() || '未命名世界书', entries };
    if (isNew) addWorldbook(data); else updateWorldbook(base.id, data);
    onClose();
  };
  const inputCls = 'w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3 py-2 text-[13px] text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40';

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center pgy-overlay" onClick={onClose}>
      <div className="relative w-full sm:max-w-md max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-3xl overflow-hidden modal-sheet backdrop-blur-xl border modal-line" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4 pb-2 shrink-0 border-b border-cream-dark/10 dark:border-accent/10">
          <div className="text-sm font-medium text-brown">{isNew ? '新建世界书' : '编辑世界书'}</div>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center text-brown-light/70" aria-label="关闭世界书编辑"><X size={20} /></button>
        </div>
        <div className="overflow-y-auto p-4 space-y-3">

        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="世界书名称" className={inputCls} />

        {/* 七八〇批：原理说明收进可折叠，文案未改 */}
        <Expl summary="注入与缓存规则" text="100%常驻的↑/↓Char条目进入稳定缓存（合计最多3600字）；关键词、概率常驻和@Depth只在本轮需要时进入动态尾（最多2400字）。跨书相同正文只注入一次。动态尾名额按优先级分配（数大者先进），块内先后按注入位置排布、@Depth贴末。" />

        <div className="text-[11px] text-brown-light/45 flex items-center justify-between">
          <span>条目（{entries.length}）</span>
          <button onClick={() => { setEntries((es) => [...es, blankEntry()]); setOpenIdx(entries.length); }} className="flex items-center gap-1 text-accent"><Plus size={13} /> 添加条目</button>
        </div>

        {entries.length > 1 && <div className="text-[10px] text-brown-light/30 text-center">长按条目拖动可调整顺序</div>}
        <DragList items={entries} keyOf={(_, i) => `wb-e-${i}`} onReorder={(next) => { setEntries(next); setOpenIdx(null); }} className="space-y-2" renderItem={(e, i) => (
            <div className="rounded-xl border border-cream-dark/15 dark:border-accent/10 overflow-hidden">
              <div className="w-full flex items-center gap-1.5 px-3 py-2">
                <button onClick={() => setOpenIdx(openIdx === i ? null : i)} className="flex-1 flex items-center gap-2 text-left min-w-0">
                  <span className="flex-1 text-[13px] text-brown truncate">{e.comment || e.keys.join('/') || '未命名条目'}</span>
                  <span className="text-[10px] text-brown-light/40 shrink-0">{e.constant ? '常驻' : '关键词'}</span>
                </button>
                <button onClick={() => setEntries((es) => [...es, { ...es[i] }])} className="p-1 text-brown-light/30 hover:text-accent shrink-0"><Copy size={13} /></button>
                <button onClick={() => { setEntries((es) => es.filter((_, idx) => idx !== i)); setOpenIdx(null); }} className="p-1 text-brown-light/30 hover:text-rose-warm shrink-0"><Trash2 size={13} /></button>
                <button onClick={() => patch(i, { disabled: !e.disabled })} className={`w-8 h-[18px] rounded-full shrink-0 relative transition-colors ${!e.disabled ? 'bg-accent' : 'bg-brown-light/25'}`}><span className={`absolute top-0.5 w-[14px] h-[14px] rounded-full bg-white transition-all ${!e.disabled ? 'left-[15px]' : 'left-0.5'}`} /></button>
                <button onClick={() => setOpenIdx(openIdx === i ? null : i)} className="shrink-0"><ChevronDown size={14} className={`text-brown-light/30 transition-transform ${openIdx === i ? 'rotate-180' : ''}`} /></button>
              </div>
              {openIdx === i && (
                <div className="px-3 pb-3 space-y-2 border-t border-cream-dark/10">
                  <input value={e.comment} onChange={(ev) => patch(i, { comment: ev.target.value })} placeholder="条目名称" className={inputCls} />
                  <textarea value={e.content} onChange={(ev) => patch(i, { content: ev.target.value })} placeholder="条目内容（激活时注入提示词）" rows={3} className={`${inputCls} resize-none`} />
                  <div className="flex gap-2">
                    <button onClick={() => patch(i, { constant: true })} className={`flex-1 py-1.5 rounded-lg text-[12px] ${e.constant ? 'bg-amber/15 text-amber' : 'bg-cream-dark/15 text-brown-light/50'}`}>常驻（100%进稳定层）</button>
                    <button onClick={() => patch(i, { constant: false })} className={`flex-1 py-1.5 rounded-lg text-[12px] ${!e.constant ? 'bg-mint/15 text-mint' : 'bg-cream-dark/15 text-brown-light/50'}`}>关键词触发</button>
                  </div>
                  {!e.constant && (
                    <>
                      <input value={e.keys.join(', ')} onChange={(ev) => patch(i, { keys: ev.target.value.split(',').map((s) => s.trim()).filter(Boolean) })} placeholder="触发词（逗号分隔，如：魔法学院, 院长）" className={inputCls} />
                      <div className="flex gap-2">
                        <div className="flex-[1.5]">
                          <div className="text-[10px] text-brown-light/45 mb-0.5">二级关键词(选填)</div>
                          <input value={(e.secondaryKeys || []).join(', ')} onChange={(ev) => patch(i, { secondaryKeys: ev.target.value.split(',').map((s) => s.trim()).filter(Boolean), selective: true })} placeholder="逗号分隔" className={inputCls} />
                        </div>
                        <div className="flex-1">
                          <div className="text-[10px] text-brown-light/45 mb-0.5">二级逻辑</div>
                          <select value={e.selectiveLogic ?? 0} onChange={(ev) => patch(i, { selectiveLogic: Number(ev.target.value) })} className={inputCls}>
                            <option value={0}>任一同现</option>
                            <option value={1}>非全部同现</option>
                            <option value={2}>全都不在</option>
                            <option value={3}>全部同现</option>
                          </select>
                        </div>
                      </div>
                      {!!(e.secondaryKeys || []).length && <div className="text-[10px] leading-relaxed text-brown-light/40">主触发词命中后，还要按二级逻辑复核这些词才出场（如「全都不在」=排除词）。</div>}
                      {/* 九六一批：匹配语义开关（默认=酒馆口径：不区分大小写、子串命中） */}
                      <div className="flex gap-2">
                        <button onClick={() => patch(i, { caseSensitive: !e.caseSensitive })} className={`flex-1 py-1.5 rounded-lg text-[11px] ${e.caseSensitive ? 'bg-amber/15 text-amber' : 'bg-cream-dark/15 text-brown-light/50'}`}>区分大小写{e.caseSensitive ? '·开' : '·关'}</button>
                        <button onClick={() => patch(i, { matchWholeWords: !e.matchWholeWords })} className={`flex-1 py-1.5 rounded-lg text-[11px] ${e.matchWholeWords ? 'bg-amber/15 text-amber' : 'bg-cream-dark/15 text-brown-light/50'}`}>整词匹配{e.matchWholeWords ? '·开' : '·关'}</button>
                      </div>
                      <Expl summary="大小写/整词是什么" text="默认不区分大小写：英文触发词 Magic、magic、MAGIC 都算命中（推荐保持关）。整词匹配开启后，英文触发词只按完整单词命中——art 不再误中 start；中文触发词没有词边界，此开关对它天然不生效。二级关键词同样遵循这两个开关。" />
                    </>
                  )}
                  {/* 四四二〇批：位置/深度/优先级对全部条目开放编辑（四二三〇批引擎起三字段
                      对关键词条目同样生效：预算竞争+块内排布），此前仅常驻条目可编且无优先级框。 */}
                  <div className="flex gap-2 items-center">
                    <div className="flex-1">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">注入位置</div>
                      <select value={e.position} onChange={(ev) => patch(i, { position: Number(ev.target.value) })} className={inputCls}>
                        {POSITIONS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}
                      </select>
                    </div>
                    {e.position === 4 && (
                      <div className="w-16">
                        <div className="text-[10px] text-brown-light/45 mb-0.5">深度</div>
                        <NumInput value={e.depth ?? 4} onNum={(v) => patch(i, { depth: v })} className={inputCls} />
                      </div>
                    )}
                    <div className="w-16">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">优先级</div>
                      <NumInput value={e.order ?? 100} onNum={(v) => patch(i, { order: v })} className={inputCls} />
                    </div>
                  </div>
                  {!e.constant && (
                    <Expl text="关键词命中后进入本轮动态尾；块内先后由注入位置和深度决定——↑/↓Char类靠前当背景，@Depth贴末（深度越小越贴近本轮），优先级数大的条目先抢注入预算。为保护缓存不改写历史前缀。" />
                  )}
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">概率%</div>
                      <NumInput value={e.probability ?? 100} onNum={(v) => patch(i, { probability: v })} className={inputCls} />
                    </div>
                    <div className="flex-1">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">粘性(保持N条)</div>
                      <NumInput value={e.sticky ?? 0} onNum={(v) => patch(i, { sticky: v })} className={inputCls} />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">冷却(N条内不再触发)</div>
                      <NumInput value={e.cooldown ?? 0} onNum={(v) => patch(i, { cooldown: v })} className={inputCls} />
                    </div>
                    <div className="flex-1">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">延迟(聊满N条才启用)</div>
                      <NumInput value={e.delay ?? 0} onNum={(v) => patch(i, { delay: v })} className={inputCls} />
                    </div>
                  </div>
                  <Expl summary="粘性/冷却/延迟怎么算" text="粘性/冷却/延迟按聊天消息条数计，0=不用：触发后免关键词多留N条；触发过后N条内不再来；聊天不满N条前不出场。只影响出场时机，100%常驻进稳定层的条目不受影响。" />
                  {/* 九六二批：互斥组（同组每轮只出一条） */}
                  <div className="flex gap-2">
                    <div className="flex-[1.5]">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">互斥组(选填)</div>
                      <input value={e.group ?? ''} onChange={(ev) => patch(i, { group: ev.target.value.trim() || undefined })} placeholder="如：装束" className={inputCls} />
                    </div>
                    <div className="flex-1">
                      <div className="text-[10px] text-brown-light/45 mb-0.5">组权重</div>
                      <NumInput value={e.groupWeight ?? 100} onNum={(v) => patch(i, { groupWeight: v })} className={inputCls} />
                    </div>
                  </div>
                  {!!e.group && <Expl summary="互斥组怎么用" text="同一组名的条目同轮被触发时只随机出一条（权重大的更常被抽中），适合同一件事的多种写法/变体，避免全员挤进注入预算互相打架。填多个组名用逗号分隔。粘性生效中的条目直接赢；100%常驻进稳定层的条目不参与。" />}
                  {e.constant && (e.probability ?? 100) < 100 && <div className="text-[10px] text-amber/70">概率低于100%时不会进入稳定层，只在抽中轮次进入动态尾。</div>}
                  {e.constant && e.position === 4 && <div className="text-[10px] text-amber/70">@Depth按缓存安全模式放在本轮动态尾，不改写旧历史消息；深度参与块内排布，数值越小越贴近本轮对话。</div>}
                </div>
              )}
            </div>
          )} />
          {!entries.length && <div className="text-[11px] text-brown-light/30 text-center py-4">还没有条目，点上面「添加条目」</div>}

        </div>
        <div className="flex gap-2 p-4 pt-2 shrink-0 border-t border-cream-dark/10 dark:border-accent/10">
          {!isNew && <button onClick={() => { deleteWorldbook(base.id); onClose(); }} className="px-3 py-2.5 rounded-xl bg-rose-warm/10 text-rose-warm/80 text-[13px] flex items-center gap-1"><Trash2 size={14} /> 删世界书</button>}
          <SaveButton onSave={save} className="flex-1 py-2.5 rounded-xl bg-accent text-white text-[13px] font-medium" />
        </div>
      </div>
    </div>,
    document.body,
  );
}
