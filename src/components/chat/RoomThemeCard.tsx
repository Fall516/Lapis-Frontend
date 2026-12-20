import { useEffect, useState } from 'react';
import { Palette } from 'lucide-react';
import { useAppStore, type Room } from '../../stores/appStore';
import { invalidateRoleThemeScheme, loadRoleThemeOptions, type RoleThemeOption } from '../../utils/roleTheme';
import { Expl } from '../Expl';

export function RoomThemeCard({ room }: { room: Room }) {
  const updateRoom = useAppStore((state) => state.updateRoom);
  const [options, setOptions] = useState<RoleThemeOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || options.length || loading) return;
    setLoading(true);
    void loadRoleThemeOptions().then(setOptions).finally(() => setLoading(false));
  }, [open, options.length, loading]);
  const selected = room.themeSchemeOverride?.id || '';
  return (
    <div className="page-card p-3 space-y-2" style={{ borderRadius: '0.9rem' }}>
      <button type="button" onClick={() => setOpen((value) => !value)} className="w-full flex items-center gap-2 text-left">
        <Palette size={14} className="text-accent shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[12px] text-brown">群聊主题</span>
          <span className="block text-[9.5px] text-brown-light/45 truncate">{room.themeSchemeOverride?.name || '跟随设置里的全局主题'}</span>
        </span>
        <span className="text-[10px] text-accent/70">{open ? '收起' : '选择'} ›</span>
      </button>
      {open && (
        <>
          <select
            value={selected}
            disabled={loading}
            onChange={(event) => {
              const id = event.target.value;
              if (!id) updateRoom(room.id, { themeSchemeOverride: undefined });
              else {
                const scheme = options.find((row) => row.id === id);
                if (scheme) { invalidateRoleThemeScheme(id); updateRoom(room.id, { themeSchemeOverride: { id, name: scheme.name } }); }
              }
            }}
            className="w-full rounded-xl border border-accent/12 bg-cream/45 dark:bg-black/15 px-2.5 py-2 text-[11px] text-brown outline-none focus:border-accent/35"
          >
            <option value="">跟随全局主题</option>
            {options.map((scheme) => <option key={scheme.id} value={scheme.id}>{scheme.name}</option>)}
          </select>
          <Expl text="群聊里统一使用这一套主题；背景优先级是群聊自定义背景、群聊主题背景、全局背景。成员自己的单聊主题不受影响。" />
        </>
      )}
    </div>
  );
}
