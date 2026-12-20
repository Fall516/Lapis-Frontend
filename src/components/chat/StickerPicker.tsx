import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Star, ImagePlus, Loader2, Smile, Trash2, GripVertical } from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import { SearchField } from '../SearchField';
import { listStickers, patchSticker, deleteSticker, uploadSticker, stickerSyncIssue } from '../../utils/stickers';
import { stickerImageUrl, stickerMarkup, type Sticker } from '../../utils/stickerFormat';
import { parseStickerOrder } from '../../utils/stickerOrder';

export function StickerPicker({ aiId, onSelect, onClose }: { aiId: string; onSelect: (text: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<Sticker[]>([]);
  const [tab, setTab] = useState('全部表情');
  const [editingId, setEditingId] = useState('');
  const [deletingId, setDeletingId] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [order, setOrder] = useState<string[]>(() => { try { return parseStickerOrder(localStorage.getItem(`sticker-order:${aiId}`)); } catch { return []; } });
  const drag = useRef('');
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const toggle = (id: string) => setSelected((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  const stopDrag = () => { clearTimeout(hold.current); drag.current = ''; };
  const input = useRef<HTMLInputElement>(null);
  const lock = useRef(false);
  const alive = useRef(true);
  const roleName = useAppStore((s) => s.roles.find((r) => r.id === aiId)?.name || '当前角色');
  const refresh = async () => {
    // 先用本机 30 秒缓存立即绘制，后台再同步，避免每次打开都卡在网络请求。
    const cached = await listStickers(aiId).catch(() => []);
    if (alive.current && cached.length) setItems(cached);
    const rows = await listStickers(aiId, true);
    if (alive.current) { setItems(rows); if (stickerSyncIssue(aiId)) setNotice(stickerSyncIssue(aiId)); }
  };
  useEffect(() => {
    alive.current = true;
    void refresh().catch((e) => setNotice(e.message));
    const changed = (event: Event) => { if ((event as CustomEvent).detail?.shared || (event as CustomEvent).detail?.aiId === aiId) void refresh().catch((e) => setNotice(e.message)); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pgy:stickers-updated', changed); window.addEventListener('keydown', esc);
    return () => { alive.current = false; window.removeEventListener('pgy:stickers-updated', changed); window.removeEventListener('keydown', esc); };
  }, [aiId]);
  const importFiles = async (files: File[]) => {
    if (lock.current) return;
    lock.current = true; setBusy('准备导入'); setNotice('');
    const added: Sticker[] = [], errors: string[] = [];
    try {
      for (const [i, file] of files.entries()) {
        setBusy(`导入 ${i + 1}/${files.length}`);
        try { added.push(await uploadSticker(aiId, file)); } catch (e: any) { errors.push(`${file.name}：${e.message}`); }
      }
      setNotice(`已导入 ${added.length} 张。点击图片会在输入框上方预览；发给${roleName}时，TA才会首次看图并写下理解。${errors.length ? ` ${errors.join('；')}` : ''}`);
    } catch (e: any) { setNotice(e.message); }
    finally { await refresh().catch(() => {}); lock.current = false; setBusy(''); }
  };
  const shown = items.filter((s) => (tab !== '已收藏' || s.favorite)
    && `${s.name} ${s.description} ${s.meaning} ${s.userNote || ''}`.includes(search.trim())).sort((a, b) => {
      const x = order.indexOf(a.id), y = order.indexOf(b.id);
      return (x < 0 ? 10000 : x) - (y < 0 ? 10000 : y);
    });
  const editing = items.find((s) => s.id === editingId);
  const choose = (s: Sticker) => { if (selecting) { toggle(s.id); return; } onSelect(stickerMarkup({ ...s, description: '', meaning: '' })); onClose(); };
  const toggleFavorite = async (s: Sticker) => {
    const next = !s.favorite;
    setItems((old) => old.map((item) => item.id === s.id ? { ...item, favorite: next } : item));
    try { await patchSticker(aiId, s.id, { favorite: next }); setNotice(next ? '已存进收藏室。' : '已从收藏室移除。'); }
    catch (e: any) { setItems((old) => old.map((item) => item.id === s.id ? { ...item, favorite: s.favorite } : item)); setNotice(e.message); }
  };
  return createPortal(<div className="fixed inset-0 z-[200] flex items-end sm:items-center justify-center pgy-overlay" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label="表情包" className="w-full sm:max-w-lg max-h-[85dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl modal-sheet modal-line border backdrop-blur-xl text-brown p-5 pb-[max(20px,env(safe-area-inset-bottom))] shadow-2xl" onClick={(e) => e.stopPropagation()}>
      <header className="flex items-center justify-between mb-3"><h2 className="flex items-center gap-2"><Smile size={19} />表情包 · 发给{roleName}</h2><button aria-label="关闭表情包" className="p-3" onClick={onClose}><X size={18} /></button></header>
      <div className="flex gap-2 mb-3">{['全部表情', '已收藏'].map((t) => <button key={t} onClick={() => setTab(t)} aria-pressed={t === tab} className={`px-3 py-2 rounded-xl ${t === tab ? 'bg-accent/20' : 'bg-brown/5'}`}>{t}</button>)}
        <button className="ml-auto flex gap-1 items-center px-2 py-2" disabled={!!busy} onClick={() => input.current?.click()}><ImagePlus size={16} />添加图片</button></div>
      <p className="text-xs text-brown-light mb-3">星标会把表情存进收藏室。<button className="text-accent underline ml-1" onClick={() => { onClose(); useAppStore.getState().setPage('collections'); }}>打开收藏室</button></p>
      <div className="flex items-center gap-2 text-sm mb-3"><button className={`px-3 py-2 rounded-xl ${selecting ? 'bg-accent/20' : 'bg-brown/5'}`} onClick={() => { setSelecting(!selecting); setSelected([]); }}>{selecting ? '完成管理' : '管理表情'}</button>{selecting && <><button className="px-3 py-2 rounded-xl bg-brown/5" onClick={() => setSelected(shown.every((s) => selected.includes(s.id)) ? [] : shown.map((s) => s.id))}>{shown.length > 0 && shown.every((s) => selected.includes(s.id)) ? '取消全选' : '全选'}</button><span className="text-xs text-brown-light">{selected.length ? `已勾选 ${selected.length} 张，再点一次可取消单张` : '点图片勾选，可再点一次取消'}</span><button disabled={!selected.length || !!busy} className="ml-auto px-3 py-2 rounded-xl bg-red-500/10 text-red-500 disabled:opacity-40" onClick={() => setDeletingId('__selected__')}>删除所选（{selected.length}）</button></>}</div>
      <input ref={input} type="file" multiple accept="image/png,image/jpeg,image/gif,image/webp" className="hidden" onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; void importFiles(files); }} />
      <SearchField aria-label="搜索表情包" placeholder="搜名字、画面或含义" className="mb-3" value={search} onChange={(e) => setSearch(e.target.value)} onClear={() => setSearch('')} clearLabel="清空表情包搜索" />
      <details className="text-xs text-brown-light mb-3"><summary>添加和使用说明</summary><p className="mt-2">可以一次选一张或多张，每张不超过4MB。上传后可以选填“我的说明”。第一次发给某个角色时，TA在原聊天里看图并保存自己的理解；同一角色之后复用这份理解，也能自行发表情。换一个角色，由那个角色首次收到时再理解一次。GIF保留动画，识别仅看首帧。收藏整段聊天时，中间的表情也会保留。删除会同时从角色的表情目录移除，TA之后不再使用；历史聊天里的图片保留，其他角色已保存的理解也保留。重新上传同一张图片后，当前角色会重新理解一次。</p></details>
      {busy && <p role="status" className="flex items-center gap-2 text-sm mb-3"><Loader2 className="animate-spin" size={14} />{busy}</p>}
      {notice && <p role="status" className="text-xs mb-3">{notice}</p>}
      {editing && createPortal(<div className="fixed inset-0 z-[220] flex items-center justify-center p-5 pgy-overlay" onClick={(e) => { e.stopPropagation(); setEditingId(''); }}><section role="dialog" aria-modal="true" aria-label="表情说明与角色理解" onClick={(e) => e.stopPropagation()} className="w-full max-w-lg max-h-[80dvh] overflow-y-auto rounded-3xl modal-sheet modal-line border shadow-2xl text-brown p-5 text-sm">
        <div className="flex justify-between items-center mb-2"><span>{editing.name}</span><button aria-label="收起说明" className="p-2" onClick={() => setEditingId('')}><X size={14} /></button></div>
        <label className="block">我的说明（选填）<textarea aria-label="我的说明（选填）" maxLength={240} rows={2} className="block w-full min-w-0 rounded-lg bg-cream p-2 mt-1" placeholder="例如：我用它表示收到或开心" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        <button className="text-accent py-2" disabled={!!busy} onClick={async () => { if (lock.current) return; lock.current = true; setBusy('保存我的说明'); try { await patchSticker(aiId, editing.id, { userNote: note }); await refresh(); setNotice('我的说明已保存；不会覆盖角色的理解。'); } catch (e: any) { setNotice(e.message); } finally { lock.current = false; setBusy(''); } }}>保存我的说明</button>
        {notice && <p role="status" aria-live="polite" className="rounded-xl bg-accent/10 px-3 py-2 text-xs text-accent">{notice}</p>}
        <p className="font-medium mt-2">{roleName}的理解</p>
        {editing.meaning ? <><p className="break-words mt-1">画面：{editing.description}</p><p className="break-words mt-1">含义：{editing.meaning}</p><p className="text-xs text-brown-light mt-1">已记住，以后不再重复识别。</p></> : <p className="text-xs text-brown-light mt-1">{editing.recognitionId ? '还没有收到TA的理解。请查看聊天中的首次消息是否发送成功；重试原消息会继续原来的交接。' : `第一次发给${roleName}后，TA会在这里写下自己的理解。`}</p>}
      </section></div>, document.body)}
      {deletingId && createPortal(<div className="fixed inset-0 z-[220] flex items-center justify-center p-5 pgy-overlay" onClick={(e) => { e.stopPropagation(); setDeletingId(''); }}><section role="alertdialog" aria-modal="true" aria-label="删除表情包" onClick={(e) => e.stopPropagation()} className="w-full max-w-sm rounded-3xl modal-sheet modal-line border shadow-2xl text-brown p-5 text-sm">
        <p>从共用表情库删除{deletingId === '__selected__' ? `所选 ${selected.length} 张图片` : '这张图片'}？删除后会同时从{roleName}的表情目录移除，TA之后不再使用；历史聊天和卡片里的图片保留。重新上传可让当前角色重新理解。</p>
        <div className="flex gap-4 mt-2"><button className="p-2" disabled={!!busy} onClick={() => setDeletingId('')}>取消</button><button className="p-2 text-red-500" disabled={!!busy} onClick={async () => {
          if (lock.current) return; lock.current = true; setBusy('删除表情包');
          try { for (const id of deletingId === '__selected__' ? selected : [deletingId]) await deleteSticker(aiId, id); setDeletingId(''); setSelected([]); await refresh(); setNotice('已从表情库删除，TA之后不再使用；历史聊天里的图片保留。'); }
          catch (e: any) { setNotice(e.message); } finally { lock.current = false; setBusy(''); }
        }}>确认删除</button></div>
      </section></div>, document.body)}
      {!shown.length && <p className="text-sm text-brown-light py-8 text-center">这里还没有表情，点“添加”选择图片。</p>}
      <p className="text-xs text-brown-light mb-2">直接长按表情图片并拖动，可以调整位置。</p>
      <div className="grid grid-cols-3 gap-3 select-none">{shown.map((s) => <article key={s.id} data-sticker-id={s.id} onContextMenu={(e) => e.preventDefault()} style={{ WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as React.CSSProperties} className={`min-w-0 rounded-xl bg-brown/5 p-2 ${drag.current === s.id ? 'opacity-60 scale-95' : ''}`}>
        <div className="flex justify-between items-center"><span aria-hidden="true" className="p-2 text-brown-light"><GripVertical size={14} /></span>{selecting ? <input type="checkbox" aria-label={`选择：${s.name}`} checked={selected.includes(s.id)} onChange={() => toggle(s.id)} /> : <button className="p-2 text-brown-light" aria-label={`删除：${s.name}`} disabled={!!busy} onClick={() => setDeletingId(s.id)}><Trash2 size={14} /></button>}</div>
        <button className="w-full select-none" style={{ touchAction: 'none', WebkitUserSelect: 'none', WebkitTouchCallout: 'none' } as React.CSSProperties} aria-label={`发送或长按拖动表情：${s.meaning || s.name}`} onContextMenu={(e) => e.preventDefault()} onPointerDown={(e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); hold.current = setTimeout(() => { drag.current = s.id; }, 280); }} onPointerMove={(e) => {
          e.preventDefault(); if (!drag.current) return;
          const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sticker-id]')?.getAttribute('data-sticker-id');
          if (!target || target === drag.current) return;
          setOrder((old) => { const all = [...old.filter((id) => items.some((item) => item.id === id)), ...items.map((item) => item.id).filter((id) => !old.includes(id))]; const from = all.indexOf(drag.current), to = all.indexOf(target); if (from < 0 || to < 0) return old; all.splice(to, 0, ...all.splice(from, 1)); try { localStorage.setItem(`sticker-order:${aiId}`, JSON.stringify(all)); } catch { /* 排序仍在当前页面生效 */ } return all; });
        }} onPointerUp={() => { const moved = !!drag.current; stopDrag(); if (!moved) choose(s); }} onPointerCancel={stopDrag}><img src={stickerImageUrl(s.id)} alt={s.meaning || s.name} draggable={false} loading="eager" decoding="async" className="h-24 w-full object-contain pointer-events-none select-none" /></button>
        <div className="flex items-center"><span className="truncate text-xs flex-1">{s.name}</span><button className="p-2" title={s.favorite ? '已在收藏室' : '收藏到收藏室'} aria-label={s.favorite ? '从收藏室移除表情' : '收藏到收藏室'} onClick={() => void toggleFavorite(s)}><Star size={14} fill={s.favorite ? 'currentColor' : 'none'} /></button></div>
        <button className="text-xs text-accent py-2" onClick={() => { setEditingId(s.id); setNote(s.userNote || ''); }}>说明与角色理解</button>
      </article>)}</div>
    </section></div>, document.body);
}
