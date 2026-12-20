import { useRef, useState } from 'react';
import { Upload, Download, Trash2, ScrollText, BookMarked, Regex, Pencil, Plus, Copy } from 'lucide-react';
import { useAppStore, type RegexScript, type Worldbook, type Preset } from '../stores/appStore';
import { SubPageHeader } from '../components/SubPageHeader';
import { RegexEditor } from '../components/RegexEditor';
import { WorldbookEditor } from '../components/WorldbookEditor';
import { PresetEditor } from '../components/PresetEditor';
import { DragList } from '../components/DragList';
import { getPresetInjectionStats, getWorldbookInjectionStats, parsePresetFile, parseWorldbookFile, parseRegexFile, parseTavernJsonText } from '../utils/tavern';
import { readCardTextFile } from '../utils/cardFile';
import { SectionLabel } from '../components/SectionLabel';
import { Expl } from '../components/Expl';

type Tab = 'preset' | 'worldbook' | 'regex';

const TABS: { key: Tab; label: string; icon: any }[] = [
  { key: 'preset', label: '预设', icon: ScrollText },
  { key: 'worldbook', label: '世界书', icon: BookMarked },
  { key: 'regex', label: '正则', icon: Regex },
];

// 八七〇批：编辑感小节标题，治"按钮/提示/列表糊成一片"。九九一批：视觉收编进公共 SectionLabel，这里只留薄壳保住调用点。
function TavernSection({ children }: { children: React.ReactNode }) {
  return <SectionLabel className="pt-1">{children}</SectionLabel>;
}

export function TavernPage() {
  const tavernTab = useAppStore((s) => s.tavernTab);
  const [tab, setTab] = useState<Tab>(tavernTab);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const roles = useAppStore((s) => s.roles);
  const rooms = useAppStore((s) => s.rooms);
  const updateRole = useAppStore((s) => s.updateRole);
  const updateRoom = useAppStore((s) => s.updateRoom);
  const bindRoomId = useAppStore((s) => s.tavernBindRoomId);
  const role = roles.find((r) => r.id === currentAiId);
  const room = bindRoomId ? rooms.find((r) => r.id === bindRoomId) : null;
  const target = room || role; // 绑定目标：群(从群聊抽屉进来)或当前角色
  const updateTarget = (patch: any) => { if (room) updateRoom(room.id, patch); else if (role) updateRole(role.id, patch); };
  const fileRef = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');

  // 目标"用不用"某项(开关=绑定)。预设单选，世界书/正则多选。
  const presetOn = (id: string) => target?.presetId === id;
  const togPreset = (id: string) => target && updateTarget({ presetId: presetOn(id) ? undefined : id });
  const wbOn = (id: string) => !!target?.worldbookIds?.includes(id);
  const togWb = (id: string) => { if (!target) return; const cur = target.worldbookIds || []; updateTarget({ worldbookIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }); };
  const rgOn = (id: string) => !!target?.regexIds?.includes(id);
  const togRg = (id: string) => { if (!target) return; const cur = target.regexIds || []; updateTarget({ regexIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id] }); };
  const Switch = ({ on, onClick }: { on: boolean; onClick: () => void }) => (
    <button onClick={onClick} className={`w-9 h-5 rounded-full shrink-0 relative transition-colors ${on ? 'bg-accent' : 'bg-brown-light/25'}`} title={on ? '该角色已启用' : '点击启用'}>
      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${on ? 'left-[18px]' : 'left-0.5'}`} />
    </button>
  );
  const [editRegex, setEditRegex] = useState<RegexScript | 'new' | null>(null);
  const [editWb, setEditWb] = useState<Worldbook | 'new' | null>(null);
  const [editPreset, setEditPreset] = useState<Preset | 'new' | null>(null);

  const presets = useAppStore((s) => s.presets);
  const worldbooks = useAppStore((s) => s.worldbooks);
  const regexScripts = useAppStore((s) => s.regexScripts);
  const addPreset = useAppStore((s) => s.addPreset);
  const deletePreset = useAppStore((s) => s.deletePreset);
  const addWorldbook = useAppStore((s) => s.addWorldbook);
  const deleteWorldbook = useAppStore((s) => s.deleteWorldbook);
  const addRegexScript = useAppStore((s) => s.addRegexScript);
  const deleteRegexScript = useAppStore((s) => s.deleteRegexScript);
  const reorderPresets = useAppStore((s) => s.reorderPresets);
  const reorderWorldbooks = useAppStore((s) => s.reorderWorldbooks);
  const reorderRegexScripts = useAppStore((s) => s.reorderRegexScripts);

  const flash = (m: string) => { setNote(m); setTimeout(() => setNote(''), 2500); };

  const dl = (filename: string, obj: any) => {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = filename.replace(/[\\/:*?"<>|]/g, '_') + '.json'; a.click();
    URL.revokeObjectURL(url);
  };

  const onImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    let n = 0;
    for (const f of files) {
      try {
        // 八三三批(VF)：剥UTF-8 BOM再parse；一〇二六批：UTF-16 文件经编码嗅探同样能读
        const json = parseTavernJsonText(await readCardTextFile(f));
        const base = f.name.replace(/\.json$/i, '');
        if (tab === 'preset') { addPreset(parsePresetFile(json, base)); n++; }
        else if (tab === 'worldbook') { addWorldbook(parseWorldbookFile(json, base)); n++; }
        else { addRegexScript(parseRegexFile(json, base)); n++; }
      } catch { flash(`「${f.name}」解析失败，可能不是有效的酒馆 JSON`); }
    }
    if (n) flash(`已导入 ${n} 项`);
  };

  const accept = '.json,application/json';

  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <SubPageHeader title="预设 / 世界书 / 正则" icon={<ScrollText size={20} className="text-accent" />} />

      <div className="text-[11px] text-center text-accent/80 bg-accent/8 rounded-xl py-1.5">
        开关将启用到：{room ? `群「${room.name}」` : `角色「${role?.name || '当前'}」`}
      </div>

      {/* tab 切换 */}
      <div className="flex gap-2">
        {TABS.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-xl text-[13px] transition-colors ${
              tab === key ? 'bg-accent text-white' : 'bg-white dark:bg-[#252220] text-brown-light/55'
            }`}
          >
            <Icon size={14} /> {label}
          </button>
        ))}
      </div>

      <TavernSection>导入与新建</TavernSection>
      <input ref={fileRef} type="file" accept={accept} multiple onChange={onImport} className="hidden" />
      <button
        onClick={() => fileRef.current?.click()}
        className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-accent/10 text-accent text-[13px] font-medium active:scale-95 transition-transform"
      >
        <Download size={15} /> 导入{TABS.find((t) => t.key === tab)?.label} JSON（可多选）
      </button>
      <button
        onClick={() => (tab === 'regex' ? setEditRegex('new') : tab === 'worldbook' ? setEditWb('new') : setEditPreset('new'))}
        className="w-full flex items-center justify-center gap-2 py-2 rounded-xl bg-cream-dark/15 dark:bg-[#1c1a17] text-brown-light/70 text-[13px] active:scale-95 transition-transform"
      >
        <Plus size={15} /> 新建{tab === 'regex' ? '正则' : tab === 'worldbook' ? '世界书' : '预设'}
      </button>
      {note && <div className="text-[12px] text-accent/80 text-center">{note}</div>}

      <TavernSection>素材库</TavernSection>
      {/* 一一五〇批：三个页签的注入机制说明收进可折叠（文案未动）；共用一个折叠态，切页签不弹开 */}
      <Expl className="px-1" summary="这类素材怎么进提示词"
        text={tab === 'preset' ? '预设是慢变规则：按预算进入稳定系统层，只在保存/切换后更新一次；之后复用缓存，不会每轮整包重发。'
          : tab === 'worldbook' ? '100%常驻Char条目进稳定层；关键词、概率与@Depth条目本地命中后才进本轮动态尾，并受独立预算保护。'
          : '正则只处理本轮输入副本与AI输出，0提示词字符，不进入模型系统提示。'} />

      {/* 列表（长按某项拖动可改上下顺序） */}
      {(tab === 'preset' ? presets.length : tab === 'worldbook' ? worldbooks.length : regexScripts.length) > 0 && (
        <div className="text-[10px] text-brown-light/45 text-center -mb-1">长按拖动可调整顺序</div>
      )}
      <div className="space-y-2">
        {tab === 'preset' && (presets.length ? (
          <DragList items={presets} keyOf={(p) => p.id} onReorder={reorderPresets} className="space-y-2" renderItem={(p) => (
            <div className="page-card p-3 flex items-center gap-1.5">
              <ScrollText size={15} className="text-accent/50 shrink-0" />
              <button onClick={() => setEditPreset(p)} className="min-w-0 flex-1 text-left">
                <div className="text-[13px] text-brown truncate">{p.name}</div>
                {(() => { const s = getPresetInjectionStats(p); return <div className="text-[11px] text-brown-light/40">稳定 {s.chars}{s.fullChars > s.chars ? `/${s.fullChars}` : ''}字 · {s.enabledParts}段启用</div>; })()}
              </button>
              <button onClick={() => setEditPreset(p)} className="p-1 text-brown-light/30 hover:text-accent"><Pencil size={15} /></button>
              <button onClick={() => addPreset({ name: p.name + ' 副本', prompts: p.prompts, promptOrder: p.promptOrder, params: p.params })} className="p-1 text-brown-light/30 hover:text-accent"><Copy size={14} /></button>
              <button onClick={() => dl(p.name, { name: p.name, prompts: p.prompts, promptOrder: p.promptOrder, params: p.params })} className="p-1 text-brown-light/30 hover:text-accent"><Upload size={14} /></button>
                <button onClick={() => deletePreset(p.id)} className="p-2.5 -m-2 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all"><Trash2 size={14} /></button>
              <Switch on={presetOn(p.id)} onClick={() => togPreset(p.id)} />
            </div>
          )} />
        ) : <Empty />)}

        {tab === 'worldbook' && (worldbooks.length ? (
          <DragList items={worldbooks} keyOf={(w) => w.id} onReorder={reorderWorldbooks} className="space-y-2" renderItem={(w) => (
            <div className="page-card p-3 flex items-center gap-1.5">
              <BookMarked size={15} className="text-accent/50 shrink-0" />
              <button onClick={() => setEditWb(w)} className="min-w-0 flex-1 text-left">
                <div className="text-[13px] text-brown truncate">{w.name}</div>
                {(() => { const s = getWorldbookInjectionStats([w.id], worldbooks); return <div className="text-[11px] text-brown-light/40">常驻 {s.stable.chars}字 · 按需 {s.dynamicEntries}条</div>; })()}
              </button>
              <button onClick={() => setEditWb(w)} className="p-1 text-brown-light/30 hover:text-accent"><Pencil size={15} /></button>
              <button onClick={() => addWorldbook({ name: w.name + ' 副本', entries: w.entries })} className="p-1 text-brown-light/30 hover:text-accent"><Copy size={14} /></button>
              <button onClick={() => dl(w.name, { name: w.name, entries: w.entries })} className="p-1 text-brown-light/30 hover:text-accent"><Upload size={14} /></button>
                <button onClick={() => deleteWorldbook(w.id)} className="p-2.5 -m-2 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all"><Trash2 size={14} /></button>
              <Switch on={wbOn(w.id)} onClick={() => togWb(w.id)} />
            </div>
          )} />
        ) : <Empty />)}

        {tab === 'regex' && (regexScripts.length ? (
          <DragList items={regexScripts} keyOf={(r) => r.id} onReorder={reorderRegexScripts} className="space-y-2" renderItem={(r) => (
            <div className="page-card p-3 flex items-center gap-1.5">
              <Regex size={15} className="text-accent/50 shrink-0" />
              <button onClick={() => setEditRegex(r)} className="min-w-0 flex-1 text-left">
                <div className="text-[13px] text-brown truncate">{r.name}</div>
                <div className="text-[11px] text-brown-light/40">{r.entries.length} 条 · 本地处理 · 0提示字</div>
              </button>
              <button onClick={() => setEditRegex(r)} className="p-1 text-brown-light/30 hover:text-accent"><Pencil size={15} /></button>
              <button onClick={() => addRegexScript({ name: r.name + ' 副本', entries: r.entries })} className="p-1 text-brown-light/30 hover:text-accent"><Copy size={14} /></button>
              <button onClick={() => dl(r.name, { name: r.name, entries: r.entries })} className="p-1 text-brown-light/30 hover:text-accent"><Upload size={14} /></button>
                <button onClick={() => deleteRegexScript(r.id)} className="p-2.5 -m-2 text-brown-light/30 hover:text-rose-warm active:scale-95 transition-all"><Trash2 size={14} /></button>
              <Switch on={rgOn(r.id)} onClick={() => togRg(r.id)} />
            </div>
          )} />
        ) : <Empty />)}
      </div>

      {/* key 按当前编辑对象变化 → 每次打开不同条目都重新挂载，让编辑器内部 useState 用新数据重新初始化
          (否则常驻挂载时 useState 只在首挂载(那时是null)跑一次，点开已有条目会显示空) */}
      <RegexEditor key={`rx-${editRegex && editRegex !== 'new' ? editRegex.id : editRegex || 'none'}`} script={editRegex} onClose={() => setEditRegex(null)} />
      <WorldbookEditor key={`wb-${editWb && editWb !== 'new' ? editWb.id : editWb || 'none'}`} book={editWb} onClose={() => setEditWb(null)} />
      <PresetEditor key={`ps-${editPreset && editPreset !== 'new' ? editPreset.id : editPreset || 'none'}`} preset={editPreset} onClose={() => setEditPreset(null)} />
    </div>
  );
}

function Empty() {
  return <div className="text-[12px] text-brown-light/45 text-center py-8">还没有，点上面「导入 JSON」添加</div>;
}
