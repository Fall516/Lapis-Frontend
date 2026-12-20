import { useState } from 'react';
import { Sparkles, Loader2 } from 'lucide-react';
import { generateModuleEntry, resolveRoleCreativeConn } from '../utils/summaryGen';
import { useChatStore, noteAutonomousLanding } from '../stores/chatStore';
import { useGenStore, genKey } from '../stores/genStore';

// 板块生成的内容进聊天框时的引子(角色像主动做了这件事一样开口)。软策略：只是自然的一句起头，不是模板指令。
const CHAT_LEAD: Record<string, string> = {
  // 八九二批：'read'→'reading'——共读页的 moduleKey 是 'reading'，键名对不上导致这条引子从未生效过。
  diary: '（写了篇日记）', mumble: '', dream: '（记下一个梦）', music: '（想推首歌给你）',
  mood: '', money: '（记了笔零花钱）', doi: '', qa: '', reading: '（读到一段想分享）',
  countdown: '（想起一个日子）', todo: '（把一件想做的事记在了心上）', poem: '（写了一首双盲诗）', games: '（想到一个小游戏）',
  dailyplan: '（规划了下今天）',
};

/**
 * 通用「生成一次」按钮：让当前选中角色真写一条该板块的新内容，存进对应表，完成后回调刷新。
 * - 优先走该角色自己的通道；没配时回退系统AI，保持"TA自己写/自己记"的人格连续性。
 * - 生成中转圈；SPA 内切页面/切后台组件常驻、fetch 不中断、转圈保持(彻底杀进程的极端情况除外)。
 * - pushToChat(默认开)：我的"生成"指令不进聊天，但角色写出来的内容会像它主动发的一样落进聊天框。
 * 用法：<GenerateOnceButton moduleKey="diary" aiId={targetAiId} onDone={load} />
 */
export function GenerateOnceButton({ moduleKey, aiId, onDone, title = '让 TA 生成一条', pushToChat = true }: {
  moduleKey: string;
  aiId: string;
  onDone?: () => void | Promise<void>;
  title?: string;
  pushToChat?: boolean;
}) {
  const [err, setErr] = useState('');
  // 生成状态放全局(按 角色:板块 分key)：切页面/切回来都保持转圈，且不同板块/角色可并行生成。
  const key = genKey(aiId, moduleKey);
  const genning = useGenStore((s) => !!s.active[key]);

  const handle = async () => {
    if (useGenStore.getState().isActive(key)) return; // 这个板块正在生成就别重复触发
    const conn = resolveRoleCreativeConn(aiId);
    if (!conn) { setErr('先给这个角色配好自己的通道；角色内容不由系统AI代写'); setTimeout(() => setErr(''), 4000); return; }
    useGenStore.getState().start(key); setErr('');
    try {
      const r = await generateModuleEntry(aiId, moduleKey, conn); // 组件卸载也不中断——promise 继续跑
      if (r.ok) {
        if (pushToChat && r.text) {
          const lead = CHAT_LEAD[moduleKey];
          const pushed = lead ? `${lead}\n${r.text}` : r.text;
          useChatStore.getState().pushAssistantMessage(aiId, pushed, undefined, false, false, undefined, undefined, undefined, r.usage); // 一〇二六：真实上游用量随消息落库
          // 二三七批·落地回灌(同二二一/二三六批一类)：这条是单发请求写出来的，续用会话里的TA不知道
          // "自己"发过——记进落地账本，下一轮开口时告知TA一次，防"我什么时候写的日记？"式不认账。
          noteAutonomousLanding(aiId, pushed);
        }
        await onDone?.();
      } else { setErr(r.msg || '生成失败'); setTimeout(() => setErr(''), 4000); }
    } finally {
      useGenStore.getState().end(key); // 无论成功失败都清全局标记
    }
  };

  return (
    <div className="relative">
      <button
        onClick={handle}
        disabled={genning}
        title={title}
        className="p-2 rounded-xl text-brown-light/40 hover:text-peach hover:bg-peach/5 transition-all active:scale-90 disabled:opacity-40"
      >
        {genning ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}
      </button>
      {err && (
        <div className="absolute right-0 top-full mt-1 z-20 whitespace-nowrap text-[10px] text-rose-warm/90 bg-cream/95 dark:bg-[#15120f]/95 px-2 py-1 rounded-lg shadow-md border border-rose-warm/20">
          {err}
        </div>
      )}
    </div>
  );
}
