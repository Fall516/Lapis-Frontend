import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sprout } from 'lucide-react';
import { useAppStore, type Role, type RoleStardewCompanion } from '../../stores/appStore';
import { stardewCompanionRequestPreferences, resolveStardewCompanion } from '../../utils/stardewCompanionPreferences';
import { selectStardewRole, useStardewEffectiveMode } from '../../utils/stardewEffectiveMode';
import { OverlayCloseButton } from '../OverlayCloseButton';
import { ToggleSwitch } from '../ToggleSwitch';
import { NumInput } from '../NumInput';

const RELATIONSHIP_STYLE_OPTIONS = [
  {
    value: 'natural' as const,
    label: '本色相处',
    description: '沿用这个角色平时的语气，只对农场状态做自然回应。',
  },
  {
    value: 'otome' as const,
    label: '乙女恋爱',
    description: '更主动抓住送礼、约会、节日和亲密里程碑，但不替你决定关系。',
  },
  {
    value: 'yandere' as const,
    label: '病娇向',
    description: '只在虚构游戏场景里增加黏人和吃醋张力；现实跟踪、伤害和控制永远不被执行。',
  },
];

function DurationFields({ label, totalSeconds, onChange }: {
  label: string;
  totalSeconds: number;
  onChange: (seconds: number) => void;
}) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return (
    <div className="flex items-center gap-2 text-[11px] text-brown-light/65">
      <span className="min-w-0 flex-1">{label}</span>
      <label className="flex items-center gap-1">
        <NumInput aria-label={`${label}分钟`} step={1} value={minutes}
          onNum={(v) => onChange(Math.max(0, Math.round(v)) * 60 + seconds)}
          className="w-16 rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 text-right font-mono text-[11px] text-brown outline-none dark:border-white/8 dark:bg-white/[0.04]" />
        <span>分</span>
      </label>
      <label className="flex items-center gap-1">
        <NumInput aria-label={`${label}秒钟`} step={1} value={seconds}
          onNum={(v) => onChange(minutes * 60 + Math.max(0, Math.round(v)))}
          className="w-14 rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 text-right font-mono text-[11px] text-brown outline-none dark:border-white/8 dark:bg-white/[0.04]" />
        <span>秒</span>
      </label>
    </div>
  );
}

export function StardewCompanionDialog({ role, onClose, embedded = false }: { role: Role; onClose: () => void; embedded?: boolean }) {
  const updateRole = useAppStore((state) => state.updateRole);
  const mode = useStardewEffectiveMode(role.id);
  const [draft, setDraft] = useState<RoleStardewCompanion>(() => resolveStardewCompanion(role));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    setDraft(resolveStardewCompanion(role));
    setNotice('');
    // 同角色保存后的 store 回写不能清掉成功提示。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role.id]);

  const patchDraft = (patch: Partial<RoleStardewCompanion>) => {
    setDraft((value) => resolveStardewCompanion({ stardewCompanion: value }, patch));
  };
  const confirm = async () => {
    const next = resolveStardewCompanion(role, draft);
    updateRole(role.id, { stardewCompanion: next });
    setBusy(true);
    setNotice('');
    const result = await selectStardewRole(role.id, stardewCompanionRequestPreferences(role, next));
    setBusy(false);
    setNotice(result.ok ? `已把 ${role.name} 设为星露谷陪伴角色` : (result.error || '设置失败'));
  };

  const content = (
    <>
        <div className="flex items-start gap-2.5">
          <Sprout size={17} className="mt-0.5 shrink-0 text-emerald-600" />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium text-brown">星露谷陪伴</div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-brown-light/50">
              让Fall里的「{role.name}」通过 KOA 进入星露谷；普通聊天、MC 和星露谷始终是同一个角色、同一份记忆。
            </div>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-cream-dark/15 bg-white/20 p-3 dark:border-white/6 dark:bg-white/[0.025]">
          <div className="text-[11px] text-brown-light/65">星露谷相处路线</div>
          <div className="mt-2 grid grid-cols-3 gap-1.5" role="group" aria-label="星露谷相处路线">
            {RELATIONSHIP_STYLE_OPTIONS.map((option) => {
              const selected = draft.relationshipStyle === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => patchDraft({ relationshipStyle: option.value })}
                  className={`rounded-lg border px-2 py-2 text-[10px] transition ${selected
                    ? 'border-emerald-600/70 bg-emerald-600/12 text-emerald-800 dark:text-emerald-200'
                    : 'border-cream-dark/15 bg-white/25 text-brown-light/65 hover:bg-white/40 dark:border-white/8 dark:bg-white/[0.03]'}`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          <div className="mt-2 text-[9px] leading-relaxed text-brown-light/48">
            {RELATIONSHIP_STYLE_OPTIONS.find((option) => option.value === draft.relationshipStyle)?.description}
          </div>
          <div className="mt-1 text-[9px] leading-relaxed text-brown-light/38">这是星露谷当轮的玩法偏好，不会改普通聊天人格、记忆或模型会话；随时可切回本色相处。</div>
        </div>

        <div className="mt-3 space-y-3 rounded-xl border border-cream-dark/15 bg-white/20 p-3 dark:border-white/6 dark:bg-white/[0.025]">
          <label className="block text-[11px] text-brown-light/65">
            <span className="mb-1.5 block">A 线长期计划时长</span>
            <div className="flex items-center gap-2">
              <input aria-label="A 线长期计划时长" type="range" min={30} max={180} step={5} value={draft.planHorizonMinutes}
                onChange={(event) => patchDraft({ planHorizonMinutes: Number(event.target.value) })} className="min-w-0 flex-1 accent-emerald-600" />
              <span className="w-14 text-right font-mono text-[10px]">{draft.planHorizonMinutes} 分</span>
            </div>
          </label>
          <div className="text-[9px] leading-relaxed text-brown-light/42">进农场没有计划或整条计划完成时，A 线建立至少六阶段的 30–180 分钟计划；它不会被 B 线周期复盘整条覆盖。</div>

          <div className="border-t border-cream-dark/12 pt-3 dark:border-white/5">
            <DurationFields label="B 线自主判断间隔" totalSeconds={draft.modelIntervalSeconds}
              onChange={(modelIntervalSeconds) => patchDraft({ modelIntervalSeconds })} />
          </div>
          <div className="text-[9px] leading-relaxed text-brown-light/42">B 线只记录独立增量复盘或合理续期，绝不改写 A 线计划；聊天和重要事件立即判断。0 分 0 秒只关闭定时判断，不关闭聊天、A 线或 C 线。</div>

          <div className="flex items-center justify-between gap-3 border-t border-cream-dark/12 pt-3 dark:border-white/5">
            <div>
              <div className="text-[11px] text-brown-light/65">C 线本机反射</div>
              <div className="mt-0.5 text-[9px] leading-relaxed text-brown-light/42">跟随、停下、工具动作、安全兜底和计划推进尽量在本机完成，不调用模型。</div>
            </div>
            <ToggleSwitch checked={draft.localReflexesEnabled} onCheckedChange={(localReflexesEnabled) => patchDraft({ localReflexesEnabled })} label="C 线本机反射" />
          </div>
        </div>

        <div className="mt-3 rounded-xl bg-emerald-500/8 px-3 py-2 text-[9px] leading-relaxed text-brown-light/55">
          KOA 本机适配器按需启动，不会新增长驻服务。角色在游戏里的发言、行动里程碑会回到同一角色时间线和记忆；Claude 订阅、GPT 订阅、自定义 API 都沿角色当前通道生效。
        </div>
        {notice && <div className="mt-2.5 text-center text-[10px] text-accent/85">{notice}</div>}
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={busy} onClick={onClose} className="flex-1 rounded-xl bg-cream-dark/35 px-3 py-2.5 text-[12px] text-brown disabled:opacity-50">取消</button>
          <button type="button" disabled={busy} onClick={() => { void confirm(); }} className="flex-[1.4] rounded-xl bg-emerald-600 px-3 py-2.5 text-[12px] text-white disabled:opacity-50">
            {busy ? '正在连接…' : mode.selectedAiId === role.id ? '确定并保存本角色设置' : '确定并设为星露谷陪伴'}
          </button>
        </div>
    </>
  );

  if (embedded) return content;
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[72] flex items-center justify-center p-3 pgy-overlay" onClick={onClose}>
      <div className="relative max-h-[90vh] w-[min(94vw,390px)] overflow-y-auto rounded-2xl border modal-line modal-sheet p-4 pt-12 shadow-xl" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${role.name}的星露谷陪伴设置`}>
        <OverlayCloseButton onClose={onClose} className="right-3 top-2" label="关闭星露谷陪伴设置" />
        {content}
      </div>
    </div>,
    document.body,
  );
}
