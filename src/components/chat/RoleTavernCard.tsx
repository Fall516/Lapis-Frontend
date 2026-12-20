import { ChevronRight } from 'lucide-react';
import { useAppStore, type Role } from '../../stores/appStore';
import { getPresetInjectionStats, getWorldbookInjectionStats } from '../../utils/tavern';
import { Expl } from '../Expl';

// 聊天右侧栏：预设/世界书/正则三条横条。点整条 → 进 TavernPage 对应 tab(在那里选用哪个+编辑+开关)。
export function RoleTavernCard({ role, onNavigate }: { role: Role; onNavigate: () => void }) {
  const presets = useAppStore((s) => s.presets);
  const worldbooks = useAppStore((s) => s.worldbooks);
  const regexScripts = useAppStore((s) => s.regexScripts);
  const setPage = useAppStore((s) => s.setPage);
  const setTavernTab = useAppStore((s) => s.setTavernTab);
  const setTavernBindRoom = useAppStore((s) => s.setTavernBindRoom);

  const preset = presets.find((p) => p.id === role.presetId);
  const presetStats = getPresetInjectionStats(preset);
  const wbStats = getWorldbookInjectionStats(role.worldbookIds, worldbooks);
  const wbN = [...new Set(role.worldbookIds || [])].filter((id) => worldbooks.some((book) => book.id === id)).length;
  const rgN = [...new Set(role.regexIds || [])].filter((id) => regexScripts.some((script) => script.id === id)).length;

  const presetValue = !preset
    ? '未选'
    : `${preset.name} · 稳定 ${presetStats.chars}${presetStats.fullChars > presetStats.chars ? `/${presetStats.fullChars}` : ''}字`;
  const worldbookValue = !wbN
    ? '未选'
    : `常驻 ${wbStats.stable.chars}字 · 按需 ${wbStats.dynamicEntries}条`;
  const regexValue = !rgN ? '未选' : `${rgN}个 · 本地0提示字`;

  const go = (t: 'preset' | 'worldbook' | 'regex') => {
    setTavernTab(t);
    setTavernBindRoom(null);
    // 六一五〇批：右栏是 portal 到 body 的常驻前景层；只切 page 会让目标页已经
    // 挂在底下、但整块仍被右栏盖住。先通知宿主收栏，再切到对应酒馆页签。
    onNavigate();
    setPage('tavern');
  };

  const Row = ({ t, label, value }: { t: 'preset' | 'worldbook' | 'regex'; label: string; value: string }) => (
    <button onClick={() => go(t)} className="w-full flex items-center justify-between py-2.5 active:opacity-60 transition">
      <span className="text-[13px] text-brown">{label}</span>
      <span className="flex items-center justify-end gap-1 text-[12px] text-brown-light/45 min-w-0 max-w-[72%]" title={value}>
        <span className="truncate">{value}</span>
        <ChevronRight size={14} />
      </span>
    </button>
  );

  return (
    <div className="page-card p-3 divide-y divide-cream-dark/12 dark:divide-accent/10" style={{ borderRadius: '0.9rem' }}>
      <Row t="preset" label="预设" value={presetValue} />
      <Row t="worldbook" label="世界书" value={worldbookValue} />
      <Row t="regex" label="正则" value={regexValue} />
      {/* 七八〇批：说明收进可折叠，文案未改 */}
      <div className="pt-2">
        <Expl text="预设/常驻进入稳定缓存；关键词命中才进本轮；正则只在本机处理，不发给AI。" />
      </div>
    </div>
  );
}
