import { useState, useEffect } from 'react';
import { X, Check, Sparkles } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { RoleAvatar } from './RoleAvatar';
import { SUMMARY_MODULES, type SummaryModule } from '../utils/summaryModules';
import { Expl } from './Expl';

interface Props {
  open: boolean;
  onClose: () => void;
  /** 可勾选的板块；不传=全部 12 个。漫游页可只传 roaming 一个并锁定。 */
  modules?: SummaryModule[];
  /** true 时隐藏板块勾选区（板块已锁定，只选角色）。 */
  lockModules?: boolean;
  /** 标题，默认"生成摘要"。 */
  title?: string;
  /** 打开时默认勾选的角色（空间页切到某角色时传该角色，让"生成摘要"默认就只生成它）。不传=全部。 */
  defaultRoleIds?: string[];
  /** true 时顶部显示「内容 / 摘要」两种模式切换：内容=让角色真写一条条目进板块(并落进聊天框)；摘要=只做概括统计。 */
  allowContentMode?: boolean;
  /** 点"生成"回调：选中的角色 id 列表 + 板块 key 列表 + 模式('content' 生成条目 / 'summary' 生成摘要)。 */
  onGenerate: (roleIds: string[], moduleKeys: string[], mode: 'content' | 'summary') => void;
}

export function SummaryGenerateModal({ open, onClose, modules, lockModules, title, defaultRoleIds, allowContentMode, onGenerate }: Props) {
  const roles = useAppStore((s) => s.roles);
  const mods = modules ?? SUMMARY_MODULES;

  const [roleIds, setRoleIds] = useState<string[]>(() => defaultRoleIds ?? roles.map((r) => r.id));
  const [moduleKeys, setModuleKeys] = useState<string[]>(() => mods.map((m) => m.key));
  const [mode, setMode] = useState<'content' | 'summary'>('content');

  // 每次打开时，按传入的默认值重置勾选（默认某角色或全部）
  useEffect(() => {
    if (open) setRoleIds(defaultRoleIds && defaultRoleIds.length ? defaultRoleIds : roles.map((r) => r.id));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open) return null;

  const allRoles = roleIds.length === roles.length;
  const allMods = moduleKeys.length === mods.length;
  const toggleRole = (id: string) =>
    setRoleIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const toggleMod = (k: string) =>
    setModuleKeys((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));

  const canGen = roleIds.length > 0 && moduleKeys.length > 0;

  const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => (
    <button
      onClick={onClick}
      className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[12px] border transition-colors ${
        on
          ? 'bg-accent/15 border-accent/40 text-brown'
          : 'bg-cream/30 border-cream-dark/30 text-brown-light/50'
      }`}
    >
      {on && <Check size={12} className="text-accent" />}
      {children}
    </button>
  );

  return (
    <div className="fixed inset-0 flex items-center justify-center z-[999] p-4 pgy-overlay">
      <div className="relative w-full max-w-sm modal-sheet backdrop-blur-xl rounded-2xl border modal-line p-5 space-y-4 max-h-[85dvh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <span className="text-[14px] text-brown font-medium flex items-center gap-1.5">
            <Sparkles size={15} className="text-accent" /> {title || (allowContentMode ? '一键生成' : '生成摘要')}
          </span>
          <button onClick={onClose} className="-my-2 -mr-2 min-w-9 min-h-9 inline-flex items-center justify-center rounded-lg hover:bg-cream-dark/30 transition-colors" aria-label="关闭总结生成">
            <X size={18} className="text-brown-light/70" />
          </button>
        </div>

        {/* 模式切换：内容 / 摘要 */}
        {allowContentMode && (
          <div className="flex gap-1 p-0.5 bg-cream-dark/20 dark:bg-white/10 rounded-xl">
            {([['content', '生成内容', '让角色真写条目进板块'], ['summary', '生成摘要', '只做概括统计']] as const).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setMode(k)}
                className={`flex-1 py-1.5 text-[12px] rounded-lg transition-colors ${mode === k ? 'bg-white/85 dark:bg-white/15 text-brown shadow-sm' : 'text-brown-light/45'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {/* 角色选择 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-brown-light/45 uppercase tracking-wider">为哪些角色生成</span>
            <button
              onClick={() => setRoleIds(allRoles ? [] : roles.map((r) => r.id))}
              className="text-[11px] text-accent/70 hover:text-accent"
            >
              {allRoles ? '全不选' : '全选'}
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {roles.map((r) => (
              <Chip key={r.id} on={roleIds.includes(r.id)} onClick={() => toggleRole(r.id)}>
                <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={16} />
                {r.name}
              </Chip>
            ))}
          </div>
        </div>

        {/* 板块选择（锁定时隐藏） */}
        {!lockModules && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-brown-light/45 uppercase tracking-wider">生成哪些板块</span>
              <button
                onClick={() => setModuleKeys(allMods ? [] : mods.map((m) => m.key))}
                className="text-[11px] text-accent/70 hover:text-accent"
              >
                {allMods ? '全不选' : '全选'}
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {mods.map((m) => (
                <Chip key={m.key} on={moduleKeys.includes(m.key)} onClick={() => toggleMod(m.key)}>
                  {m.name}
                </Chip>
              ))}
            </div>
          </div>
        )}

        <Expl label="查看生成方式与消耗说明" text={allowContentMode && mode === 'content'
            ? '让所选角色各板块真写一条新内容（存进对应板块，同时落进该角色聊天框，像它主动做的一样）。只动所选角色自己的数据，会消耗 token，仅点"生成"时触发。'
            : '让 AI 后台读取所选角色各板块的数据、写出摘要和概览统计（只动所选角色自己的数据）。会消耗 token，仅在你点"生成"时触发。'} />

        <button
          disabled={!canGen}
          onClick={() => { onGenerate(roleIds, moduleKeys, allowContentMode ? mode : 'summary'); onClose(); }}
          className={`w-full py-3 rounded-2xl text-[13px] transition-colors ${
            canGen ? 'bg-accent text-white active:scale-[0.98]' : 'bg-cream-dark/30 text-brown-light/30'
          }`}
        >
          {allowContentMode && mode === 'content' ? '生成内容' : '生成摘要'} · {roleIds.length} 个角色 · {lockModules ? '当前板块' : `${moduleKeys.length} 个板块`}
        </button>
      </div>
    </div>
  );
}
