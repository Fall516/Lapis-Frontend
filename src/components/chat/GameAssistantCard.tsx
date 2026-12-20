import { useMemo, useState } from 'react';
import { ChevronDown, Gamepad2, RotateCcw } from 'lucide-react';
import { useAppStore, type Role, type RoleGameAssistant } from '../../stores/appStore';
import { resetGameAssistantVariables } from '../../utils/gameAssistant';
import { gameAssistantScriptChildren } from '../../utils/gameAssistantSettings';
import { ToggleSwitch } from '../ToggleSwitch';
import { Expl } from '../Expl';
import { GameAssistantFeatures } from './GameAssistantFeatures';

const DEFAULTS: RoleGameAssistant = {
  enabled: false,
  templates: true,
  variables: true,
  contentInjection: true,
  promptInjection: true,
  helperScripts: true,
};

function scriptCount(rows: RoleGameAssistant['scripts']): number {
  let count = 0;
  for (const raw of (rows || []) as unknown[]) {
    if (!raw) continue;
    if (typeof raw === 'string' || Array.isArray(raw)) { count += 1; continue; }
    const row = raw as NonNullable<RoleGameAssistant['scripts']>[number];
    if (row.enabled === false) continue;
    if ([row.content, row.script, row.code].some((value) => typeof value === 'string' && value.trim())) count += 1;
    const children = gameAssistantScriptChildren(row);
    if (children) count += scriptCount(children);
  }
  return count;
}

export function GameAssistantCard({ role }: { role: Role }) {
  const updateRole = useAppStore((state) => state.updateRole);
  const globalChatFontSize = useAppStore((state) => state.chatFontSize);
  const isDark = useAppStore((state) => state.darkMode) === 'dark';
  const [expanded, setExpanded] = useState(false);
  const [resetArmed, setResetArmed] = useState(false);
  const cfg = { ...DEFAULTS, ...(role.gameAssistant || {}) };
  const gameCardOpacity = Math.max(0, Math.min(1, role.gameCardOpacity ?? 0.42));
  const gameCardFontSize = Math.max(12, Math.min(30, role.gameCardFontSize ?? globalChatFontSize));
  const gameCardContentWidth = Math.max(60, Math.min(100, role.gameCardContentWidth ?? 100));
  const defaultTextColor = isDark ? '#edf1f7' : '#344054';
  const defaultActionColor = role.gameCardTextColor || defaultTextColor;
  const scripts = useMemo(() => scriptCount(cfg.scripts), [cfg.scripts]);
  const patch = (next: Partial<RoleGameAssistant>) => {
    updateRole(role.id, { gameAssistant: { ...cfg, ...next } });
    // 游戏配置由本轮活动管线即时读取，不清除角色原有的稳定记忆快照。
  };
  return (
    <div className="page-card p-3" style={{ borderRadius: '0.9rem' }}>
      <div className="flex items-center gap-2.5">
        <Gamepad2 size={15} className="text-accent shrink-0" />
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
          aria-expanded={expanded}
          aria-label={`${expanded ? '收起' : '展开'}游戏助手设置`}
        >
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] text-brown">游戏助手</div>
            <div className="text-[9.5px] text-brown-light/45 truncate">{scripts ? `${scripts} 个卡内脚本 · ` : ''}{cfg.enabled ? '仅此角色已开启' : '此角色已关闭'}</div>
          </div>
          <ChevronDown size={13} className={`shrink-0 text-brown-light/40 transition-transform ${expanded ? 'rotate-180' : ''}`} />
        </button>
        <ToggleSwitch checked={cfg.enabled} onCheckedChange={() => patch({ enabled: !cfg.enabled })} label={cfg.enabled ? '关闭这个角色的游戏助手' : '开启这个角色的游戏助手'} />
      </div>
      {expanded && cfg.enabled && (
        <div className="mt-2 rounded-xl border border-cream-dark/14 bg-white/20 p-2.5 dark:border-white/5 dark:bg-white/[0.025]">
          <div className="mb-2">
            <div className="text-[11.5px] text-brown">游戏卡显示</div>
            <div className="mt-0.5 text-[9px] text-brown-light/45">开启游戏助手即启用，只影响这个角色</div>
          </div>
          <div className="space-y-2 border-t border-cream-dark/12 pt-2 dark:border-white/5">
            <div className="flex items-center justify-between text-[9.5px] text-brown-light/58">
              <span>当前角色背景透明度</span>
              <span className="font-mono text-accent">{Math.round(gameCardOpacity * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={gameCardOpacity}
              onChange={(event) => updateRole(role.id, { gameCardOpacity: Number(event.target.value) })}
              className="w-full accent-accent"
              aria-label="游戏卡背景透明度"
            />
            <div className="flex justify-between text-[8.5px] text-brown-light/38"><span>背景完全透明</span><span>背景完全显示</span></div>
            <div className="text-[9px] leading-relaxed text-brown-light/48">
              只调这个角色的聊天背景图片，并优先于匹配主题的背景透明度；正文保持无气泡，也不会在文字后添加衬底。
            </div>
            <div className="border-t border-cream-dark/12 pt-2 dark:border-white/5">
              <div className="flex items-center justify-between text-[9.5px] text-brown-light/58">
                <span>当前角色正文字号</span>
                <span className="font-mono text-accent">{gameCardFontSize}px</span>
              </div>
              <input
                type="range"
                min={12}
                max={30}
                step={1}
                value={gameCardFontSize}
                onChange={(event) => updateRole(role.id, { gameCardFontSize: Number(event.target.value) })}
                className="mt-1.5 w-full accent-accent"
                aria-label="当前角色游戏卡正文字号"
              />
              <div className="mt-0.5 flex items-center justify-between text-[8.5px] text-brown-light/38">
                <span>12px</span>
                <button type="button" onClick={() => updateRole(role.id, { gameCardFontSize: undefined })} className="text-accent/70">跟随全局 {globalChatFontSize}px</button>
                <span>30px</span>
              </div>
              <div className="mt-1 text-[9px] leading-relaxed text-brown-light/48">这里设置后优先于匹配主题的字号；点“跟随全局”才恢复回落。</div>
            </div>
            <div className="border-t border-cream-dark/12 pt-2 dark:border-white/5">
              <div className="flex items-center justify-between text-[9.5px] text-brown-light/58">
                <span>剧情正文宽度</span>
                <span className="font-mono text-accent">{gameCardContentWidth}%</span>
              </div>
              <input
                type="range"
                min={60}
                max={100}
                step={1}
                value={gameCardContentWidth}
                onChange={(event) => updateRole(role.id, { gameCardContentWidth: Number(event.target.value) })}
                className="mt-1.5 w-full accent-accent"
                aria-label="游戏卡剧情正文宽度"
              />
              <div className="mt-0.5 flex justify-between text-[8.5px] text-brown-light/38"><span>两侧留白多</span><span>铺满屏幕</span></div>
              <div className="mt-1 text-[9px] leading-relaxed text-brown-light/48">只调整剧情文字的行宽；所有卡内界面、交互控件和可折叠内容仍按各张卡自己的宽度显示。</div>
            </div>
            {([
              ['gameCardTextColor', '正文颜色', role.gameCardTextColor || defaultTextColor, defaultTextColor],
              ['gameCardActionColor', '动作描写颜色（默认跟正文）', role.gameCardActionColor || defaultActionColor, defaultActionColor],
              ['gameCardQuoteColor', '双引号台词颜色（默认跟重点色）', role.gameCardQuoteColor || '#9a6f78', '#9a6f78'],
            ] as const).map(([key, label, value, fallback]) => (
              <div key={key} className="flex items-center gap-2 border-t border-cream-dark/12 pt-2 dark:border-white/5">
                <span className="min-w-0 flex-1 text-[9.5px] text-brown-light/58">{label}</span>
                {role[key] && <button type="button" onClick={() => updateRole(role.id, { [key]: undefined })} className="text-[8.5px] text-accent/70">恢复默认</button>}
                <input type="color" value={value || fallback} onChange={(event) => updateRole(role.id, { [key]: event.target.value })} className="h-7 w-9 rounded border-0 bg-transparent p-0" aria-label={`当前角色游戏卡${label}`} />
              </div>
            ))}
          </div>
        </div>
      )}
      {expanded && (
        <div className="mt-2 pt-1">
          <div className="mb-2 rounded-xl border border-accent/15 bg-accent/6 px-3 py-2 text-[9.5px] leading-relaxed text-brown-light/65">
            展开下面各项，管理这张卡的模板、变量、脚本、世界书和渲染；原来在“预设 / 世界书 / 正则”页导入并勾选的素材继续保留。
          </div>
          <GameAssistantFeatures role={role} cfg={cfg} patch={patch} />
          <div className="pt-2 flex items-center justify-between gap-2">
            <Expl text="子设置只属于当前角色；群聊由房间总开关决定是否启用，并继承成员自己的子设置。" />
            <button
              type="button"
              onClick={() => {
                if (!resetArmed) { setResetArmed(true); return; }
                resetGameAssistantVariables(role.id);
                setResetArmed(false);
              }}
              onBlur={() => setResetArmed(false)}
              className={`shrink-0 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[9.5px] ${resetArmed ? 'bg-rose-warm/15 text-rose-warm' : 'bg-accent/8 text-brown-light/55'}`}
            >
              <RotateCcw size={10} />{resetArmed ? '再点一次确认' : '重置变量'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
