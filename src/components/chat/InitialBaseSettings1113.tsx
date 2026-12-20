import { useAppStore, type Role } from '../../stores/appStore';
import { AMBIENT_MEMORY_LINES_MAX } from '../../utils/claudeRotationDefaults';
import { editInitialBasePolicy, resolveInitialBasePolicy, type InitialBasePolicy } from '../../utils/initialBasePolicy';
import { QuotaNumberField, QuotaSettingCard } from './QuotaSettingCard';

const PERSONALITY_ITEMS_MAX = 6;

const whole = (value: number, current: number) =>
  Number.isFinite(value) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.round(value))) : current;

// 漫游字数暂不显示：漫游的待送达状态要桥接直接告诉服务器后才会用上它。
export function InitialBaseSettings1113({ role }: { role: Role }) {
  const updateRole = useAppStore((s) => s.updateRole);
  const base = resolveInitialBasePolicy(role);
  const update = (patch: Partial<Omit<InitialBasePolicy, 'revision'>>) => {
    const initialBasePolicy = editInitialBasePolicy(role, patch);
    if (initialBasePolicy) updateRole(role.id, { initialBasePolicy });
  };
  return <QuotaSettingCard title="压缩或换窗后的第一轮"
    summary={`旧记忆 ${base.dailyMemoryChars} 字 · ${base.ambientMemoryLines} 条；人格辅助 ${base.personalityItems} 条`}
    explanation="新窗口或压缩后的第一轮，私聊按这里一次补足相关旧记忆和人格辅助，送达后各轮照当前模式。旧记忆与这一轮普通注入合计不超过这里的字数和条数，整条装入，放不下整条就跳过；人格辅助超出字数会截短。每个角色一份，正常、轻量、极简共用；没单独保存过时按「正常」档的当前值。只对 Claude、GPT 订阅私聊生效；群聊、漫游、隐藏轮、图片轮和自定义 API 不走这一项。「切走时补记忆」是这一轮发完就切走时服务器补记忆的字数。不会单独发模型请求。">
    <QuotaNumberField label="相关旧记忆" unit="字" value={base.dailyMemoryChars}
      onNum={(v) => update({ dailyMemoryChars: whole(v, base.dailyMemoryChars) })} />
    <QuotaNumberField label="最多浮起" unit="条" min={0} max={AMBIENT_MEMORY_LINES_MAX} value={base.ambientMemoryLines}
      onNum={(v) => { if (Number.isFinite(v)) update({ ambientMemoryLines: Math.max(0, Math.min(AMBIENT_MEMORY_LINES_MAX, Math.round(v))) }); }} />
    <QuotaNumberField label="切走时补记忆" unit="字" value={base.lightMemoryChars}
      onNum={(v) => update({ lightMemoryChars: whole(v, base.lightMemoryChars) })} />
    <QuotaNumberField label="人格辅助条数" unit="条" min={0} max={PERSONALITY_ITEMS_MAX} value={base.personalityItems}
      onNum={(v) => { if (Number.isFinite(v)) update({ personalityItems: Math.max(0, Math.min(PERSONALITY_ITEMS_MAX, Math.round(v))) }); }} />
    <QuotaNumberField label="人格辅助字数" unit="字" value={base.personalityChars}
      onNum={(v) => update({ personalityChars: whole(v, base.personalityChars) })} />
    {base.source === 'normal' && <p className="text-[10px] leading-5 text-brown-light" data-testid="initial-base-follows-normal">
      还没单独保存，现按「正常」档的当前值；改任意一项后单独保存，之后与各模式各改各的。
    </p>}
  </QuotaSettingCard>;
}
