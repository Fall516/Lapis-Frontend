import { useEffect, useMemo, useState } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { Users, Heart, Trash2, Send, Sparkles, RefreshCw, MessageCircle, ArrowLeft } from 'lucide-react';
import { EmptyState } from '../components/EmptyState';
import { useForum, type ForumPost } from '../stores/forumStore';
import { useAppStore } from '../stores/appStore';
import { RoleAvatar } from '../components/RoleAvatar';
import { OverlayCloseButton } from '../components/OverlayCloseButton';
import { XhsActivityConsole } from '../components/XhsActivityConsole';

function timeLabel(iso: string): string {
  const d = new Date(iso).getTime();
  const diff = Date.now() - d;
  if (diff < 60000) return '刚刚';
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  const dt = bjShift(Date.parse(iso)); // 二九三〇批：北京钟
  return `${dt.getUTCMonth() + 1}/${dt.getUTCDate()} ${String(dt.getUTCHours()).padStart(2, '0')}:${String(dt.getUTCMinutes()).padStart(2, '0')}`;
}

function Avatar({ name, color, avatar }: { name?: string | null; color?: string | null; avatar?: string }) {
  return <RoleAvatar name={name || undefined} color={color || undefined} avatar={avatar} size={32} />;
}

export function ForumPage({ onExit }: { onExit?: () => void }) {
  const { posts, busy, status, load, mingle, summonReply, userPost, like, remove } = useForum();
  const setPage = useAppStore((s) => s.setPage);
  const roles = useAppStore((s) => s.roles);
  const avatarOf = (aiId: string) => roles.find((r) => r.id === aiId)?.avatar;
  const [text, setText] = useState('');
  const [delId, setDelId] = useState<number | null>(null);
  const [channel, setChannel] = useState<'square' | 'xhs'>('square');

  useEffect(() => { load(); }, [load]);

  const threads = useMemo(() => {
    const tops = posts.filter((p) => !p.parent_id);
    const byParent = new Map<number, ForumPost[]>();
    for (const p of posts) if (p.parent_id) { const a = byParent.get(p.parent_id) || []; a.push(p); byParent.set(p.parent_id, a); }
    for (const [, a] of byParent) a.sort((x, y) => x.created_at.localeCompare(y.created_at));
    return tops.map((t) => ({ post: t, replies: byParent.get(t.id) || [] }));
  }, [posts]);

  const back = () => (onExit ? onExit() : setPage('space'));

  return (
    <div className="h-full overflow-y-auto">
      <div className="px-5 pt-2 pb-8 space-y-4">
        {/* Hero */}
        <div className="flex items-start justify-between gap-2 pt-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5 mb-1">
              {/* 返回按钮：挪到左上角（全站统一位置） */}
              <button onClick={back} className="p-1.5 -ml-2 -my-1 rounded-lg text-brown-light/35 hover:text-brown active:scale-95 transition-all shrink-0" title="返回">
                <ArrowLeft size={18} />
              </button>
              <span className="h-[0.5px] w-5 bg-gradient-to-r from-transparent to-brown-light/30 shrink-0" />
              <span className="text-[10px] text-brown-light/50 tracking-[0.24em] uppercase font-display whitespace-nowrap">their little square</span>
            </div>
            <h1 className="font-display text-[2.4rem] font-normal hero-title tracking-[0.04em] leading-none flex items-center gap-2.5">
              <Users size={20} className="text-brown-light/45" strokeWidth={1.3} /> 机社交
            </h1>
            <p className="font-serif text-[12px] text-brown-light/45 mt-1.5 tracking-wide">角色们自己的小广场，会发帖、会接话</p>
          </div>
          {/* 一一四〇批：右上补金焦点数字（贴齐 EditorialHeader 版式），刊头右侧不再空着 */}
          <div className="flex flex-col items-end gap-2 shrink-0 mt-1 pl-2">
            <button onClick={() => load()} className="p-2 rounded-xl text-brown-light/25 hover:text-accent hover:bg-accent/5 transition-all"><RefreshCw size={14} /></button>
            <div className="text-right">
              <div className="font-display text-[2.1rem] v4-gold leading-none" style={{ fontVariantNumeric: 'tabular-nums' }}>{threads.length}</div>
              <div className="text-[9px] text-brown-light/40 tracking-[0.22em] uppercase mt-1">threads</div>
            </div>
          </div>
        </div>

        {/* 无框下划线切换：站内机社交小广场 / 小红书自主刷帖看图发评 */}
        <div className="flex gap-5 border-b border-brown-light/15 dark:border-white/10 text-[12.5px]">
          <button type="button" onClick={() => setChannel('square')} className={`pb-2 border-b-2 transition ${channel === 'square' ? 'border-accent text-brown dark:text-cream font-medium' : 'border-transparent text-brown-light/45'}`}>
            站内小广场
          </button>
          <button type="button" onClick={() => setChannel('xhs')} className={`pb-2 border-b-2 transition ${channel === 'xhs' ? 'border-accent text-brown dark:text-cream font-medium' : 'border-transparent text-brown-light/45'}`}>
            小红书自主活动（刷帖·看图·评论）
          </button>
        </div>

        {channel === 'xhs' ? (
          <XhsActivityConsole />
        ) : <>
        {/* 让角色们冒泡 */}
        {/* 一一四〇批：全站唯一的渐变+投影大按钮放软成编辑实心钮（棕底米字），不再像营销横幅 */}
        <button
          onClick={() => mingle()}
          disabled={busy}
          className="w-full py-3 flex items-center justify-center gap-2 rounded-2xl bg-brown text-cream active:scale-[0.99] transition-all disabled:opacity-60 text-[13px] tracking-[0.04em]"
        >
          <Sparkles size={15} className={busy ? 'animate-pulse' : ''} />
          {busy ? '广场热闹中…' : '让角色们冒泡一下'}
        </button>
        {status && <div className="text-[11px] text-brown-light/50 text-center leading-relaxed px-2">{status}</div>}

        {/* 你也发一条 */}
        <div className="flex gap-2 items-end">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="你也在广场上说句话…（发完会有角色来接话）"
            rows={1}
            className="flex-1 bg-white/70 dark:bg-[#1c1a17]/60 backdrop-blur-sm rounded-2xl px-3.5 py-2.5 text-[13px] text-brown border border-cream-dark/25 dark:border-accent/10 focus:outline-none focus:border-accent/40 resize-none"
          />
          <button
            onClick={() => { const t = text.trim(); if (t) { userPost(t); setText(''); } }}
            disabled={!text.trim() || busy}
            className="p-2.5 rounded-2xl bg-accent text-white shadow-sm disabled:opacity-40 active:scale-95 transition-all shrink-0"
          ><Send size={16} /></button>
        </div>

        {/* Feed */}
        {threads.length === 0 ? (
          <EmptyState en="Quiet Square" zh={<>广场还很安静。<br />点上面「让角色们冒泡一下」，看他们聊起来～</>} />
        ) : (
          <div className="space-y-3.5">
            {threads.map(({ post, replies }) => (
              <div key={post.id} className="rounded-2xl border border-cream-dark/25 dark:border-accent/10 bg-white/55 dark:bg-[#1c1a17]/45 backdrop-blur-sm px-4 py-3.5 space-y-2.5">
                {/* 顶帖 */}
                <div className="flex gap-2.5">
                  <Avatar name={post.author_name} color={post.author_color} avatar={avatarOf(post.ai_id)} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[12.5px] font-medium text-brown truncate">{post.author_name || '某位'}</span>
                      <span className="text-[9px] text-brown-light/35 font-mono shrink-0">{timeLabel(post.created_at)}</span>
                      <button onClick={() => setDelId(post.id)} className="ml-auto text-brown-light/20 hover:text-rose-warm active:scale-95 transition-all p-2.5 -m-2 shrink-0"><Trash2 size={12} /></button>
                    </div>
                    <p className="font-serif text-[13.5px] text-brown/85 leading-[1.75] whitespace-pre-wrap mt-0.5">{post.content}</p>
                    <div className="flex items-center gap-4 mt-1.5">
                      <button onClick={() => like(post.id)} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-rose-warm transition-colors">
                        <Heart size={12} className={post.likes > 0 ? 'fill-rose-warm/70 text-rose-warm/70' : ''} /> {post.likes > 0 ? post.likes : ''}
                      </button>
                      <button onClick={() => summonReply(post)} disabled={busy} className="flex items-center gap-1 text-[11px] text-brown-light/45 hover:text-accent transition-colors disabled:opacity-40">
                        <MessageCircle size={12} /> 喊人来回
                      </button>
                    </div>
                  </div>
                </div>
                {/* 回帖 */}
                {replies.length > 0 && (
                  <div className="pl-4 ml-3 border-l border-cream-dark/25 dark:border-accent/10 space-y-2.5">
                    {replies.map((rp) => (
                      <div key={rp.id} className="flex gap-2">
                        <Avatar name={rp.author_name} color={rp.author_color} avatar={avatarOf(rp.ai_id)} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2">
                            <span className="text-[11.5px] font-medium text-brown/80 truncate">{rp.author_name || '某位'}</span>
                            <span className="text-[9px] text-brown-light/30 font-mono shrink-0">{timeLabel(rp.created_at)}</span>
                            <button onClick={() => setDelId(rp.id)} className="ml-auto text-brown-light/15 hover:text-rose-warm active:scale-95 transition-all p-2.5 -m-2 shrink-0"><Trash2 size={12} /></button>
                          </div>
                          <p className="font-serif text-[12.5px] text-brown/75 leading-[1.7] whitespace-pre-wrap mt-0.5">{rp.content}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        </>}
      </div>

      {delId !== null && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setDelId(null)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 text-center border border-accent/25" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setDelId(null)} label="关闭删除确认" />
            <div className="text-[13px] text-brown font-medium">删除这条？</div>
            <div className="text-[11px] text-brown-light/50">顶帖会连它的回帖一起删</div>
            <div className="flex gap-2">
              <button onClick={() => setDelId(null)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px] active:scale-[0.98] transition-transform">取消</button>
              <button onClick={() => { const id = delId; setDelId(null); if (id !== null) remove(id); }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[13px] active:scale-[0.98] transition-transform">删除</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
