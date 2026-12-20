// ── 聊天迷你桌宠 v2（2026-07-11 第五十一批·按用户三点反馈重做）──
// ① 纯透明浮贴：不占横条、不垫底色，图片多大显示多大，pointer-events 关掉不挡气泡点按。
// ② 反馈"我"：不只看它自己说的话——你刚发的话它也会立刻有表情反应（说爱你→贴贴，凶它→委屈）。
// ③ 挂钩真实状态：定期问 /api/pet/status——出门探险=走路、刚到家(10分钟内)=掏纪念品；
//    再看 pet_state 的真实心情饱腹（带时间衰减，和小屋同一套算法）——很饿=蔫蔫、心情很低=委屈。
// 优先级：出门/刚回家(硬状态) > 最新对话的即时反应 > 饿/低落(数值底色) > idle。
import { useEffect, useMemo, useRef, useState } from 'react';
import { recordGlobalOctopusTouch } from '../../utils/pgyHostBridge';
import { useChatStore } from '../../stores/chatStore';
import { supabase } from '../../utils/supabase';
import { PetSprite, classifyPetMood, parsePetExpression, broadcastPetMood, usePetMood, usePetSheets, type PetAnim } from '../PetSprite';

export function PetChatCompanion({ aiId, isPetChat }: { aiId: string; isPetChat: boolean }) {
  const messages = useChatStore((s) => s.messages);
  const [tripAnim, setTripAnim] = useState<PetAnim | null>(null);
  const [statAnim, setStatAnim] = useState<PetAnim | null>(null);

  // 最新一条消息（宠物聊天=看这场对话；别的角色聊天=不看对话只看它自己的状态）
  const last = useMemo(() => {
    if (!isPetChat) return null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i] as any;
      if (m.roomId) continue;
      if ((m.aiId || 'companion') !== aiId) continue; // 用户消息也带 aiId，别把别的聊天的消息捞进来
      return { role: m.role as string, content: String(m.content || '') };
    }
    return null;
  }, [messages, aiId, isPetChat]);

  // 即时反应：它自己标注的 [表情:xx] 优先（persona 协议，显示层已剥）→ 没标才退回关键词猜；
  // 你说的话也让它有反应（对"你"的情绪镜像——凶它→委屈、夸它→开心）
  useEffect(() => {
    if (!last || !last.content) return;
    if (last.role === 'assistant') { broadcastPetMood(parsePetExpression(last.content) || classifyPetMood(last.content)); return; }
    const t = last.content.slice(0, 200);
    let re: PetAnim | null = null;
    if (/爱你|想你|贴贴|抱抱|亲亲|喜欢你/.test(t)) re = 'love';
    else if (/笨|坏|讨厌|烦|滚|闭嘴/.test(t)) re = 'sad';
    else if (/乖|真棒|好可爱|奖励|真聪明/.test(t)) re = 'happy';
    else if (/吃|零食|饼干|布丁|投喂/.test(t)) re = 'eat';
    else if (/玩|游戏|冒险/.test(t)) re = 'play';
    else if (/[?？]$/.test(t.trim())) re = 'curious';
    if (re) broadcastPetMood(re);
  }, [last?.content, last?.role]);

  // 真实状态同步：出门/刚回家（90秒一查，很轻）；真实心情饱腹（进场查一次+5分钟一次）
  useEffect(() => {
    let dead = false;
    const checkTrip = async () => {
      try {
        const r = await fetch('/api/pet/status');
        const j = await r.json();
        if (dead) return;
        if (j.trip) setTripAnim('walk');
        else if (j.lastReturn && Date.now() - j.lastReturn.at < 10 * 60 * 1000) setTripAnim('return');
        else setTripAnim(null);
      } catch { /* 网络抖动忽略 */ }
    };
    const checkStats = async () => {
      try {
        const { data } = await supabase.from('pet_state').select('mood, hunger, updated_at').eq('ai_id', '__home__').maybeSingle();
        if (dead || !data) return;
        const h = data.updated_at ? (Date.now() - new Date(data.updated_at).getTime()) / 3600000 : 0;
        const mood = Math.max(0, Math.round((data.mood ?? 60) - h * 1.2));
        const hunger = Math.max(0, Math.round((data.hunger ?? 60) - h * 2));
        setStatAnim(hunger < 25 ? 'hungry' : mood < 25 ? 'sad' : null);
      } catch { /* 忽略 */ }
    };
    void checkTrip(); void checkStats();
    const t1 = setInterval(checkTrip, 90000);
    const t2 = setInterval(checkStats, 300000);
    return () => { dead = true; clearInterval(t1); clearInterval(t2); };
  }, []);

  const chatMood = usePetMood();
  const sheets = usePetSheets();
  // 优先级（2026-07-11 修"叫它做动作没反应"）：**正在跟它聊天时，对话表情最优先**——哪怕它人在外面探险，
  // 你叫它做个好奇张望它也当场做（出门在外≠不理你）。只有在别的角色聊天里旁观它时，才让出门/回家等硬状态优先。
  const anim: PetAnim = isPetChat
    ? ((chatMood !== 'idle' ? chatMood : null) || tripAnim || statAnim || 'idle')
    : (tripAnim || statAnim || chatMood || 'idle');
  const pressRef = useRef<{ x: number; y: number; at: number; maxDist: number; maxSpeed: number; lastX: number; lastY: number; lastAt: number; pressure: number } | null>(null);
  const tapStreakRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const [squish, setSquish] = useState<'none' | 'gentle' | 'strong'>('none');

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const now = performance.now();
    pressRef.current = {
      x: e.clientX, y: e.clientY, at: now,
      maxDist: 0, maxSpeed: 0, lastX: e.clientX, lastY: e.clientY, lastAt: now,
      pressure: typeof e.pressure === 'number' && e.pressure > 0 ? e.pressure : 0.35,
    };
    setSquish('gentle');
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pressRef.current;
    if (!p) return;
    const now = performance.now();
    const dt = Math.max(8, now - p.lastAt);
    const step = Math.hypot(e.clientX - p.lastX, e.clientY - p.lastY);
    const dist = Math.hypot(e.clientX - p.x, e.clientY - p.y);
    const speed = (step / dt) * 1000;
    p.maxDist = Math.max(p.maxDist, dist);
    p.maxSpeed = Math.max(p.maxSpeed, speed);
    if (typeof e.pressure === 'number' && e.pressure > p.pressure) p.pressure = e.pressure;
    p.lastX = e.clientX; p.lastY = e.clientY; p.lastAt = now;
    if (dist > 26 || speed > 650) setSquish('strong');
  };

  const finishPointer = () => {
    const p = pressRef.current;
    pressRef.current = null;
    setSquish('none');
    if (!p) return;
    const holdMs = Math.max(20, Math.round(performance.now() - p.at));
    const nowMs = Date.now();
    let action = 'poke';
    if (p.maxDist >= 28) {
      action = p.maxSpeed >= 620 || p.maxDist >= 52 ? 'pull' : 'rub';
    } else if (holdMs >= 520) {
      action = holdMs >= 1100 ? 'hug' : 'pat';
    } else {
      const streak = nowMs - tapStreakRef.current.lastAt < 450 ? tapStreakRef.current.count + 1 : 1;
      tapStreakRef.current = { count: streak, lastAt: nowMs };
      action = streak >= 3 ? 'triple_tap' : streak === 2 ? 'double_tap' : 'pinch';
    }
    const force01 = Math.max(0.08, Math.min(1, p.maxDist / 65 * 0.45 + p.maxSpeed / 1100 * 0.35 + holdMs / 2200 * 0.25 + (p.pressure > 0.6 ? 0.25 : 0)));
    broadcastPetMood(action === 'pull' && force01 >= 0.66 ? 'curious' : action === 'hug' || action === 'pat' || action === 'rub' ? 'love' : 'happy');
    recordGlobalOctopusTouch({
      where: 'chat2d',
      action,
      force01,
      holdMs,
      dragSpeed: Math.round(p.maxSpeed),
      at: nowMs,
    });
  };

  return (
    // 零占位浮贴：外层 h-0 保持 pointer-events-none 不挡气泡，仅 64x64 小章鱼本体接住捏捏/揉头/拉拽力度
    <div className="pet-chat-companion-anchor relative h-0 z-10 pointer-events-none select-none">
      <div
        role="button"
        aria-label="捏捏小章鱼"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={() => { pressRef.current = null; setSquish('none'); }}
        className="absolute right-3 bottom-0.5 pointer-events-auto cursor-grab active:cursor-grabbing touch-none transition-transform duration-150"
        style={{ transform: squish === 'strong' ? 'scale(1.12, 0.86)' : squish === 'gentle' ? 'scale(1.05, 0.94)' : undefined }}
      >
        <PetSprite anim={anim} sheets={sheets} size={64} />
      </div>
    </div>
  );
}
