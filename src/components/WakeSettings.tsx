// ── 随机醒来（原"自动唤醒"，2026-07-10 并入漫游）──
// 漫游的第二种节奏：不按固定间隔，而是一天里随机几个时刻"醒来"；醒来那次跑的是**完整漫游**
// （逛内容/写日记/发消息/查岗/寄明信片…都可能发生），消息会照旧落进聊天+手机推送。
// 次数填 0 = TA 自己规划：每天第一次巡检时问角色本人今天想醒几次、什么时候醒。
// 数据仍存 role.autoWake + auto_wake_config 表（老开关无缝延续，只是行为升级了）。
import { useAppStore } from '../stores/appStore';
import { NumInput } from './NumInput';
import { syncAutoWakeConfig, ensureAutoWakeInbox } from '../utils/autoWake';
import { AlarmClock } from 'lucide-react';
import { Expl } from './Expl';

export function WakeSettings({ aiId }: { aiId: string }) {
  const roles = useAppStore((s) => s.roles);
  const updateRole = useAppStore((s) => s.updateRole);
  const role = roles.find((r) => r.id === aiId);
  if (!role) return null;
  const aw = role.autoWake;
  const apply = (enabled: boolean, perDay: number) => {
    updateRole(role.id, { autoWake: { enabled, perDay } });
    const next = useAppStore.getState().roles.find((r) => r.id === role.id);
    if (next) void syncAutoWakeConfig(next);
    ensureAutoWakeInbox();
  };
  return (
    <div className="space-y-1.5 pt-0.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[12px] text-brown/80"><AlarmClock size={12} className="text-brown-light/50" />随机醒来（原自动唤醒）</div>
          <Expl text="漫游的另一种节奏：一天里随机几个时刻醒来，醒来那次是完整漫游——TA 可能逛逛、写日记、给你发消息、查岗。和上面的固定间隔漫游互不冲突。需要该角色配了订阅模型或 API 通道。" />
        </div>
        <button
          onClick={() => apply(!aw?.enabled, aw?.perDay ?? 3)}
          className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${aw?.enabled ? 'bg-accent' : 'bg-brown-light/25'}`}
          title="随机醒来开关"
        >
          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${aw?.enabled ? 'left-[18px]' : 'left-0.5'}`} />
        </button>
      </div>
      {aw?.enabled && (
        <div className="flex items-center gap-2 text-[10px] text-brown-light/55">
          <span>每天醒</span>
          <NumInput
            min={0} value={aw?.perDay ?? 3}
            onNum={(v) => apply(true, Math.max(0, Math.round(v)))} // 一八九批·用户点名去上限：填多少醒多少,只挡负数
            className="w-14 px-2 py-1 rounded-lg bg-cream-dark/30 dark:bg-white/5 border border-cream-dark/20 dark:border-accent/10 text-center text-brown"
          />
          <span>次 · 填 0 = TA 自己规划今天醒几次、什么时候醒</span>
        </div>
      )}
    </div>
  );
}
