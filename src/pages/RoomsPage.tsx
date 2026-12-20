import { useState } from 'react';
import { Users, Plus, Trash2, Pencil, Save, Check, MessageCircle, RotateCcw, X } from 'lucide-react';
import { SubPageHeader } from '../components/SubPageHeader';
import { Expl } from '../components/Expl';
import { RoleAvatar } from '../components/RoleAvatar';
import { useAppStore, type Room } from '../stores/appStore';
import { resolveRoleConn } from '../stores/chatStore';
import { GROUP_USER_REPLY_ID, initialGroupReplyCursor, MAX_GROUP_REPLY_TURNS, normalizeGroupReplySequence, roomReplyMode, type GroupReplyMode } from '../utils/groupReplyPlan';
import { useSaveFlash } from '../utils/useSaveFlash';

type Draft = {
  id?: string;
  name: string;
  memberIds: string[];
  replyMode: GroupReplyMode;
  replyRounds: number;
  multiRoundReplies: boolean;
  replySequence: string[];
};
const EMPTY: Draft = { name: '', memberIds: [], replyMode: 'random', replyRounds: 1, multiRoundReplies: false, replySequence: [] };

export function RoomsPage() {
  const rooms = useAppStore((s) => s.rooms);
  const roles = useAppStore((s) => s.roles);
  const addRoom = useAppStore((s) => s.addRoom);
  const updateRoom = useAppStore((s) => s.updateRoom);
  const deleteRoom = useAppStore((s) => s.deleteRoom);
  const setCurrentRoom = useAppStore((s) => s.setCurrentRoom);
  const setPage = useAppStore((s) => s.setPage);
  const defaultGroupRounds = useAppStore((s) => s.groupRounds);

  const [view, setView] = useState<'list' | 'edit'>('list');
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const { saved, flash, savedClass } = useSaveFlash();

  const openNew = () => { setDraft({ ...EMPTY, replyRounds: defaultGroupRounds }); setView('edit'); };
  const openEdit = (r: Room) => {
    const multiRoundReplies = r.multiRoundReplies === true;
    setDraft({
      id: r.id,
      name: r.name,
      memberIds: [...r.memberIds],
      replyMode: roomReplyMode(r.replyMode),
      replyRounds: Math.min(3, Math.max(1, Number(r.replyRounds ?? defaultGroupRounds) || 1)),
      multiRoundReplies,
      replySequence: normalizeGroupReplySequence(r.memberIds, r.replySequence, multiRoundReplies),
    });
    setView('edit');
  };

  const cleanedSequence = normalizeGroupReplySequence(draft.memberIds, draft.replySequence, draft.multiRoundReplies);
  const canSave = !!draft.name.trim() && draft.memberIds.length > 0 && (draft.replyMode !== 'fixed' || cleanedSequence.length > 0);
  const handleSave = () => {
    if (!canSave) return;
    const patch: Partial<Room> = {
      name: draft.name.trim(),
      memberIds: draft.memberIds,
      replyMode: draft.replyMode,
      replyRounds: draft.replyRounds,
      multiRoundReplies: draft.replyMode === 'fixed' && draft.multiRoundReplies,
      replySequence: draft.replyMode === 'fixed' ? cleanedSequence : [],
      replyCursor: draft.replyMode === 'fixed' ? initialGroupReplyCursor(cleanedSequence) : 0,
    };
    if (draft.id) updateRoom(draft.id, patch);
    else {
      const id = addRoom(draft.name.trim(), draft.memberIds);
      updateRoom(id, patch);
    }
    flash();
    // 停留一下让"已保存 ✓"变色可见，再跳回列表
    setTimeout(() => setView('list'), 700);
  };

  const toggleMember = (id: string) => setDraft((d) => {
    if (d.memberIds.includes(id)) {
      return { ...d, memberIds: d.memberIds.filter((x) => x !== id), replySequence: d.replySequence.filter((x) => x !== id) };
    }
    const memberIds = [...d.memberIds, id];
    return { ...d, memberIds, replySequence: d.replyMode === 'fixed' ? [...d.replySequence, id] : d.replySequence };
  });

  const setReplyMode = (mode: GroupReplyMode) => setDraft((d) => ({
    ...d,
    replyMode: mode,
    replySequence: mode === 'fixed' && d.replySequence.length === 0 ? [...d.memberIds] : d.replySequence,
  }));
  const setMultiRound = (enabled: boolean) => setDraft((d) => ({
    ...d,
    multiRoundReplies: enabled,
    replySequence: normalizeGroupReplySequence(d.memberIds, d.replySequence, enabled),
  }));
  const appendSpeaker = (id: string) => setDraft((d) => {
    if (d.replySequence.length >= MAX_GROUP_REPLY_TURNS) return d;
    if (!d.multiRoundReplies && d.replySequence.includes(id)) return d;
    return { ...d, replySequence: [...d.replySequence, id] };
  });

  // 八三二批：就绪判定直接复用发送引擎的 resolveRoleConn——群聊引擎早已支持订阅(A)角色进群
  // (sendGroupMessage 用同一函数解析成员通道，七二二批还给订阅成员做了忙预检)，
  // 本页旧判定却写死只认 API(B)，订阅角色明明能聊却被标成"不能进群"、文案还劝用户切走。
  const roleReady = (roleId: string) => {
    const role = roles.find((r) => r.id === roleId);
    return !!(role && resolveRoleConn(role));
  };

  const inputClass =
    'w-full bg-white dark:bg-[#1c1a17] rounded-xl px-3.5 py-2.5 text-sm text-brown border border-cream-dark/20 dark:border-accent/10 focus:outline-none focus:border-accent/40 transition-colors';

  // ---------- 编辑 ----------
  if (view === 'edit') {
    return (
      <div className="h-full overflow-y-auto p-5 space-y-5">
        <SubPageHeader title={draft.id ? '编辑群聊' : '新建群聊'} icon={<Users size={18} className="text-accent/50" />} />

        <div className="page-card space-y-5" style={{ borderRadius: '1.25rem' }}>
          <div className="space-y-1.5">
            <div className="text-[11px] text-brown-light/45 tracking-wide">群聊名字</div>
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="给这个群起个名字" className={inputClass} />
          </div>

          <div className="space-y-2">
            <div className="text-[11px] text-brown-light/45 tracking-wide">拉哪些角色进群（发一条，每个被选中的都会回）</div>
            {roles.map((r) => {
              const picked = draft.memberIds.includes(r.id);
              const ready = roleReady(r.id);
              return (
                <button
                  key={r.id}
                  onClick={() => toggleMember(r.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border flex items-center gap-3 ${
                    picked ? 'bg-accent/10 border-accent/30' : 'border-cream-dark/20 dark:border-accent/10 hover:bg-cream-dark/15'
                  }`}
                >
                  <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={32} />
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] text-brown truncate">{r.name}</div>
                    <div className="text-[10px] text-brown-light/40 truncate">
                      {ready ? '已就绪' : '还没配好通道——去「角色」里绑中转站(API)或配好订阅'}
                    </div>
                  </div>
                  <span className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${picked ? 'bg-accent border-accent text-white' : 'border-cream-dark/40'}`}>
                    {picked && <Check size={13} />}
                  </span>
                </button>
              );
            })}
            <Expl text="提示：走 API 或订阅的角色都能进群，各回各的。显示「还没配好通道」的成员，去「角色」页把通道配好就能参与。" />
          </div>

          <div className="space-y-3 pt-1">
            <div>
              <div className="text-[11px] text-brown-light/45 tracking-wide">发言顺序（只对这个群生效）</div>
              <div className="text-[10px] text-brown-light/35 mt-1">随机保留原来的群体编排；固定会循环走队列。你发出的这一条就算当前“我”，后面的角色会自动接到下一处“我”。</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {([['random', '随机 / 并行'], ['fixed', '固定队列']] as const).map(([mode, label]) => (
                <button key={mode} type="button" onClick={() => setReplyMode(mode)} className={`py-2 rounded-xl border text-[12px] transition ${draft.replyMode === mode ? 'bg-accent/12 border-accent/35 text-accent' : 'border-cream-dark/20 dark:border-accent/10 text-brown-light/50'}`}>{label}</button>
              ))}
            </div>

            {draft.replyMode === 'random' ? (
              <div className="flex items-center justify-between rounded-xl bg-cream-dark/12 dark:bg-[#1c1a17] px-3 py-2.5">
                <div>
                  <div className="text-[12px] text-brown">这个群回复几轮</div>
                  <div className="text-[10px] text-brown-light/35">第 1 轮成员并行，后续轮自然接话</div>
                </div>
                <div className="flex gap-1.5">
                  {[1, 2, 3].map((n) => <button key={n} type="button" onClick={() => setDraft((d) => ({ ...d, replyRounds: n }))} className={`w-8 h-7 rounded-lg text-[12px] ${draft.replyRounds === n ? 'bg-accent text-white' : 'bg-cream-dark/25 dark:bg-[#252220] text-brown-light/50'}`}>{n}</button>)}
                </div>
              </div>
            ) : (
              <div className="space-y-3 rounded-xl bg-cream-dark/12 dark:bg-[#1c1a17] p-3">
                <button type="button" onClick={() => setMultiRound(!draft.multiRoundReplies)} className="w-full flex items-center justify-between text-left">
                  <span>
                    <span className="block text-[12px] text-brown">多轮回复</span>
                    <span className="block text-[10px] text-brown-light/35 mt-0.5">开启后角色和“我”都能重复，支持 A→我→B→我、CBA→我→ABC</span>
                  </span>
                  <span className={`w-10 h-6 rounded-full p-0.5 transition ${draft.multiRoundReplies ? 'bg-accent' : 'bg-cream-dark/50 dark:bg-[#34302b]'}`}><span className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${draft.multiRoundReplies ? 'translate-x-4' : ''}`} /></span>
                </button>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-brown-light/45">当前队列 · {cleanedSequence.length}/{MAX_GROUP_REPLY_TURNS}</span>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setDraft((d) => ({ ...d, replySequence: [...d.memberIds] }))} className="inline-flex items-center gap-1 text-[10px] text-accent/75"><RotateCcw size={11} />角色顺序</button>
                      <button type="button" onClick={() => setDraft((d) => ({ ...d, replySequence: [] }))} className="text-[10px] text-brown-light/40">清空</button>
                    </div>
                  </div>
                  <div className="min-h-10 flex flex-wrap gap-1.5 rounded-lg border border-dashed border-cream-dark/35 dark:border-accent/15 p-2">
                    {cleanedSequence.length === 0 ? <span className="text-[10px] text-rose-warm/65 self-center">请从下面点至少一位发言人</span> : cleanedSequence.map((id, index) => {
                      const role = roles.find((r) => r.id === id);
                      const label = id === GROUP_USER_REPLY_ID ? '我' : (role?.name || '?');
                      return <button key={`${id}-${index}`} type="button" onClick={() => setDraft((d) => ({ ...d, replySequence: d.replySequence.filter((_, i) => i !== index) }))} className="inline-flex items-center gap-1 rounded-lg bg-accent/10 px-2 py-1 text-[11px] text-accent"><span className="opacity-45">{index + 1}</span>{label}<X size={11} /></button>;
                    })}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" disabled={cleanedSequence.length >= MAX_GROUP_REPLY_TURNS || (!draft.multiRoundReplies && cleanedSequence.includes(GROUP_USER_REPLY_ID))} onClick={() => appendSpeaker(GROUP_USER_REPLY_ID)} className="rounded-lg border border-sage/30 bg-sage/8 px-2 py-1 text-[11px] text-sage disabled:opacity-30">＋ 我</button>
                    {draft.memberIds.map((id) => {
                      const role = roles.find((r) => r.id === id);
                      const disabled = cleanedSequence.length >= MAX_GROUP_REPLY_TURNS || (!draft.multiRoundReplies && cleanedSequence.includes(id));
                      return <button key={id} type="button" disabled={disabled} onClick={() => appendSpeaker(id)} className="rounded-lg border border-accent/20 px-2 py-1 text-[11px] text-accent/75 disabled:opacity-30">＋ {role?.name || '?'}</button>;
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex gap-3">
          <button onClick={() => setView('list')} className="flex-1 py-3 rounded-2xl text-[13px] text-brown-light/55 border border-cream-dark/30 dark:border-accent/15 active:scale-[0.98] transition-transform">取消</button>
          <button onClick={handleSave} disabled={!canSave} className={`flex-1 py-3 rounded-2xl text-[13px] font-medium bg-accent text-white flex items-center justify-center gap-2 disabled:opacity-40 active:scale-[0.98] transition-all ${saved ? savedClass : ''}`}>
            {saved ? '已保存 ✓' : <><Save size={15} /> 保存</>}
          </button>
        </div>
      </div>
    );
  }

  // ---------- 列表 ----------
  return (
    <div className="h-full overflow-y-auto p-5 space-y-4">
      <SubPageHeader
        title="群聊"
        icon={<Users size={18} className="text-accent/50" />}
        right={
          <button onClick={openNew} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-accent text-white text-[12px] font-medium active:scale-95 transition-transform">
            <Plus size={14} /> 新建
          </button>
        }
      />

      <Expl className="px-1" summary="群聊怎么玩" text="把多个角色拉进一个群。每个群都能单独选择随机编排，或把角色和“我”排进循环固定队列；你每发一条就会占用当前“我”的位置，角色随后自动说到下一处“我”，不用再补发第二条来启动。" />

      {rooms.length === 0 ? (
        <div className="page-card text-center py-12 space-y-3" style={{ borderRadius: '1.5rem' }}>
          <div className="w-12 h-12 rounded-2xl bg-accent/10 flex items-center justify-center mx-auto"><Users size={20} className="text-accent/40" /></div>
          <div className="text-[13px] text-brown-light/50">还没有群聊</div>
          <button onClick={openNew} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-accent/12 text-accent text-[12px] font-medium"><Plus size={14} /> 建第一个群</button>
        </div>
      ) : (
        <div className="space-y-3">
          {rooms.map((room) => (
            <div key={room.id} className="page-card space-y-3" style={{ borderRadius: '1rem 1.5rem 1rem 1.5rem' }}>
              <div className="flex items-center gap-3">
                {/* 群头像 = 成员真头像叠排（最多4个），一眼看出群里是谁；没有成员才退回通用图标 */}
                {room.memberIds.length ? (
                  <div className="flex shrink-0 -space-x-2.5">
                    {room.memberIds.slice(0, 4).map((id) => {
                      const mr = roles.find((r) => r.id === id);
                      return (
                        <div key={id} className="rounded-full ring-2 ring-white dark:ring-[#1c1a17]" style={{ borderRadius: '9999px' }}>
                          <RoleAvatar name={mr?.name || '?'} color={mr?.color} avatar={mr?.avatar} size={30} />
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 text-white" style={{ background: '#94a683' }}><Users size={16} /></div>
                )}
                <div className="flex-1 min-w-0">
                  <div className="text-[14px] text-brown font-medium truncate">{room.name}</div>
                  <div className="text-[11px] text-brown-light/40 truncate">
                    {room.memberIds.map((id) => roles.find((r) => r.id === id)?.name || '?').join('、') || '没有成员'}
                  </div>
                  <div className="text-[10px] text-accent/55 truncate mt-0.5">
                    {roomReplyMode(room.replyMode) === 'fixed'
                      ? `固定：${normalizeGroupReplySequence(room.memberIds, room.replySequence, room.multiRoundReplies === true).map((id) => id === GROUP_USER_REPLY_ID ? '我' : (roles.find((r) => r.id === id)?.name || '?')).join(' → ') || '待设置'}`
                      : `随机编排 · ${Math.min(3, Math.max(1, Number(room.replyRounds ?? defaultGroupRounds) || 1))}轮`}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button onClick={() => { setCurrentRoom(room.id); setPage('chat'); }} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform">
                  <MessageCircle size={12} /> 进群聊
                </button>
                <button onClick={() => openEdit(room)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-[#252220] text-[11px] text-brown-light/60 active:scale-95 transition-transform">
                  <Pencil size={12} /> 编辑
                </button>
                <div className="ml-auto">
                  {confirmDelete === room.id ? (
                    <div className="flex items-center gap-1.5">
                      <button onClick={async () => { try { await deleteRoom(room.id); setConfirmDelete(null); } catch { /* keep the confirmation open for retry */ } }} className="px-2.5 py-1.5 rounded-lg bg-rose-warm text-white text-[11px] font-medium">删除</button>
                      <button onClick={() => setConfirmDelete(null)} className="px-2.5 py-1.5 rounded-lg text-brown-light/45 text-[11px]">取消</button>
                    </div>
                  ) : (
                    <button onClick={() => setConfirmDelete(room.id)} className="p-1.5 rounded-lg text-brown-light/35 hover:text-rose-warm active:scale-95 transition-all"><Trash2 size={14} /></button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
