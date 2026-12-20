import { useEffect, useState } from 'react';
import { listStickers, patchSticker } from '../../utils/stickers';
import { stickerImageUrl, stickerMarkup, type Sticker } from '../../utils/stickerFormat';
import { useAppStore, type CollectedMsg } from '../../stores/appStore';

export function CollectedStickers({ aiIds, onCard }: { aiIds: string[]; onCard: (message: CollectedMsg) => void }) {
  const [items, setItems] = useState<Array<Sticker & { aiId: string }>>([]);
  const [error, setError] = useState('');
  const roles = useAppStore((s) => s.roles);
  const ids = aiIds.join(',');
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const rows = (await Promise.all(aiIds.map(async (aiId) => (await listStickers(aiId, true)).filter((s) => s.favorite).map((s) => ({ ...s, aiId }))))).flat();
        if (alive) { setItems(rows); setError(''); }
      } catch { if (alive) setError('表情收藏暂时读取失败，请稍后重新进入。'); }
    };
    void load(); window.addEventListener('pgy:stickers-updated', load);
    return () => { alive = false; window.removeEventListener('pgy:stickers-updated', load); };
  }, [ids]);
  return <details className="rounded-2xl border border-brown-light/10 p-4" open={items.length > 0}>
    <summary className="text-sm">收藏的表情包 · {items.length}</summary>
    {error && <p className="text-xs mt-2">{error}</p>}
    {!items.length && !error && <p className="text-xs text-brown-light mt-2">在聊天加号的表情包里点星标，就会留在这里。</p>}
    <div className="grid grid-cols-3 sm:grid-cols-4 gap-3 mt-3">{items.map((s) => <div key={`${s.aiId}:${s.id}`} className="min-w-0">
      <img src={stickerImageUrl(s.id)} alt={s.meaning || s.name} title={s.description} className="h-24 w-full object-contain" />
      <p className="text-xs break-words mt-1">{s.meaning || s.name}</p>
      {s.userNote && <p className="text-xs break-words mt-1">我的说明：{s.userNote}</p>}
      <details className="text-xs mt-1"><summary>{roles.find((r) => r.id === s.aiId)?.name || '角色'}的理解</summary>
        <p className="break-words mt-1">{s.meaning ? `${s.description}；${s.meaning}` : '首次发给TA后，TA才会写下自己的理解。'}</p>
      </details>
      <div className="flex gap-2 text-xs mt-2"><button onClick={() => onCard({ id: `sticker-${s.aiId}-${s.id}`, aiId: s.aiId, role: 'user', name: s.name, content: stickerMarkup(s), timestamp: s.createdAt, collectedAt: Date.now() })}>存成卡片</button>
        <button onClick={() => void patchSticker(s.aiId, s.id, { favorite: false }).catch(() => setError('取消收藏失败，请重试'))}>取消收藏</button></div>
    </div>)}</div>
  </details>;
}
