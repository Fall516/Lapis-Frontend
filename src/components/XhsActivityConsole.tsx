import { useCallback, useEffect, useState } from 'react';
import { BookOpen, Compass, Image, MessageSquare, Play, RefreshCw, Square } from 'lucide-react';
import { useAppStore } from '../stores/appStore';
import { RoleAvatar } from './RoleAvatar';
import { XhsSettings } from './XhsSettings';
import { getXhsJournal, startXhsActivity, stopXhsActivity, type XhsJournalItem, type XhsSession } from '../utils/xhsActivity';

const PRESET_INTENTS: ReadonlyArray<{ label: string; icon: any; build: (topic: string) => string }> = [
  {
    label: '刷首页图文看图互动',
    icon: Compass,
    build: () => '浏览小红书首页推荐笔记，挑感兴趣的图文点进详情认真看配图与评论；在已授权权限内可自然点赞、收藏或留一句符合你性格的评论。',
  },
  {
    label: '搜话题看图发评论',
    icon: Image,
    build: (topic) => `在小红书搜索「${topic.trim() || '深夜书店 摄影'}」相关的图文笔记，点开看配图与正文，在已开启权限范围内点赞或发表走心评论。`,
  },
  {
    label: '查看通知与回复评论',
    icon: MessageSquare,
    build: () => '检查小红书未读通知与评论@，阅读对方发来的真实评论并在已开启评论权限时自然回复。',
  },
];

export function XhsActivityConsole() {
  const roles = useAppStore((s) => s.roles);
  const currentAiId = useAppStore((s) => s.currentAiId);
  const [selectedAiId, setSelectedAiId] = useState(currentAiId || roles[0]?.id || 'companion');
  const [topic, setTopic] = useState('');
  const [customIntent, setCustomIntent] = useState('');
  const [session, setSession] = useState<XhsSession | null>(null);
  const [entries, setEntries] = useState<XhsJournalItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const activeRole = roles.find((r) => r.id === selectedAiId) || roles[0];
  const aiId = activeRole?.id || selectedAiId;

  const loadJournal = useCallback(async () => {
    if (!aiId) return;
    try {
      const res = await getXhsJournal(aiId);
      setSession(res.session);
      setEntries(res.entries);
    } catch (e: any) {
      setNotice(e?.message || '');
    }
  }, [aiId]);

  useEffect(() => {
    void loadJournal();
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadJournal();
    }, 8000);
    return () => clearInterval(timer);
  }, [loadJournal]);

  const launchIntent = async (intentText: string) => {
    const clean = intentText.trim();
    if (!clean || !aiId || busy) return;
    setBusy(true);
    setNotice('');
    try {
      const reqId = `xhs-ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
      const res = await startXhsActivity(aiId, clean, reqId);
      setSession(res.session);
      setNotice(`已派发给 ${activeRole?.name || 'TA'}：正在执行小红书活动`);
      void loadJournal();
    } catch (e: any) {
      setNotice(e?.message || '启动失败，请确认已填接入密钥并开启下方角色小红书开关与登录');
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    if (!aiId || busy) return;
    setBusy(true);
    try {
      const res = await stopXhsActivity(aiId, session?.startedAt ? { startedAt: session.startedAt } : undefined);
      setSession(res.session);
      setNotice('已停止当前小红书活动');
      void loadJournal();
    } catch (e: any) {
      setNotice(e?.message || '停止未确认，请先点刷新');
    } finally {
      setBusy(false);
    }
  };

  const isRunning = !!session && (session.state === 'running' || session.state === 'waiting');

  return (
    <div className="space-y-4 pt-1">
      {/* 角色选择条 */}
      {roles.length > 1 && (
        <div className="flex gap-2 overflow-x-auto border-b border-brown-light/12 dark:border-white/10 pb-2">
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => { setSelectedAiId(r.id); setNotice(''); }}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 border-b-2 shrink-0 text-[11.5px] transition ${r.id === aiId ? 'border-accent text-brown dark:text-cream font-medium' : 'border-transparent text-brown-light/45'}`}
            >
              <RoleAvatar name={r.name} color={r.color} avatar={r.avatar} size={20} />
              <span>{r.name}</span>
            </button>
          ))}
        </div>
      )}

      {/* 权限、扫码登录与云端通知守护（复用通过全套契约验证的 XhsSettings） */}
      <div className="border-b border-brown-light/15 dark:border-white/10 pb-3">
        <XhsSettings aiId={aiId} />
      </div>

      {/* 一键让角色刷帖 / 看图 / 搜话题 / 发评论 */}
      <div className="space-y-2.5 border-b border-brown-light/15 dark:border-white/10 pb-3">
        <div className="flex items-center justify-between text-[11px] text-brown-light/55">
          <span className="flex items-center gap-1.5"><BookOpen size={12} className="text-accent" /> 让 {activeRole?.name || 'TA'} 自主刷小红书（刷帖 · 看图 · 评论）</span>
          {isRunning && (
            <button type="button" onClick={() => void handleStop()} disabled={busy} className="inline-flex items-center gap-1 text-rose-warm border-b border-rose-warm/60 text-[11px]">
              <Square size={10} /> 停止当前活动
            </button>
          )}
        </div>

        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder="可选搜索关键词（如：海边胶片、手冲咖啡、小章鱼手作）…"
          className="w-full bg-transparent border-0 border-b border-brown-light/20 dark:border-white/12 py-1.5 text-[12.5px] font-serif text-brown dark:text-cream placeholder:text-brown-light/35 outline-none focus:border-accent"
        />

        <div className="grid grid-cols-3 gap-2">
          {PRESET_INTENTS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={busy}
              onClick={() => void launchIntent(preset.build(topic))}
              className="flex items-center justify-center gap-1 py-2 text-[11px] text-brown dark:text-cream border-b border-accent/45 hover:border-accent active:opacity-75 disabled:opacity-40"
            >
              <preset.icon size={12} className="text-accent shrink-0" />
              <span className="truncate">{preset.label}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 pt-1">
          <input
            value={customIntent}
            onChange={(e) => setCustomIntent(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.nativeEvent.isComposing && customIntent.trim()) { void launchIntent(customIntent); setCustomIntent(''); } }}
            placeholder="或自由交代一句意图（如：去搜猫咪帖子看图并挑一篇评论）…"
            className="flex-1 min-w-0 bg-transparent border-0 border-b border-brown-light/20 dark:border-white/12 py-1.5 text-[12.5px] font-serif text-brown dark:text-cream placeholder:text-brown-light/35 outline-none focus:border-accent"
          />
          <button
            type="button"
            disabled={busy || !customIntent.trim()}
            onClick={() => { void launchIntent(customIntent); setCustomIntent(''); }}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-[11.5px] text-accent border-b border-accent disabled:opacity-35 shrink-0"
          >
            <Play size={11} /> 出发
          </button>
        </div>

        {notice && <div className="text-[11px] text-accent/90 leading-relaxed">{notice}</div>}
      </div>

      {/* 实时看图 / 刷帖 / 发评足迹流水 */}
      <div className="space-y-2">
        <div className="flex items-center justify-between text-[11px] text-brown-light/50">
          <span>近期小红书真实动作足迹 {session ? `· 已执行 ${session.step} 步` : ''}</span>
          <button type="button" onClick={() => void loadJournal()} className="inline-flex items-center gap-1 text-[10.5px] hover:text-accent">
            <RefreshCw size={11} /> 刷新足迹
          </button>
        </div>
        {entries.length === 0 ? (
          <div className="py-6 text-center text-[11.5px] text-brown-light/40 font-serif">
            还没有本轮活动足迹。先在上方「小红书」展开扫码登录并勾选浏览/评论权限，再点上方任务即可让 TA 自主刷帖看图与发评。
          </div>
        ) : (
          <div className="divide-y divide-brown-light/12 dark:divide-white/8">
            {entries.slice().reverse().map((item, idx) => (
              <div key={`${item.at}-${idx}`} className="py-2.5 space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-medium text-brown dark:text-cream">
                    {item.toolLabel}
                    {item.noteTitle ? ` · 《${item.noteTitle}》` : ''}
                    {item.imageCount ? `（已看配图 ${item.imageCount} 张）` : ''}
                    {typeof item.feedCount === 'number' ? `（读回 ${item.feedCount} 篇）` : ''}
                  </span>
                  <span className="text-[9.5px] font-mono text-brown-light/35 shrink-0">
                    #{item.step}
                  </span>
                </div>
                {item.commentPreview && (
                  <div className="pl-2.5 border-l border-accent/45 text-[12px] font-serif text-brown/85 dark:text-cream/85">
                    评论内容：「{item.commentPreview}」
                  </div>
                )}
                {item.feedTitles && item.feedTitles.length > 0 && (
                  <div className="text-[11px] text-brown-light/55 truncate">
                    刷到：{item.feedTitles.join(' / ')}
                  </div>
                )}
                {item.note && <div className="text-[11px] text-brown-light/50 font-serif">{item.note}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
