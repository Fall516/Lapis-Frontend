// ── 人格保存·传承快照（2026-07-17 第一九二批）──
// 背景：闭源模型会下架，模型自带的性格底色带不走；能带走的是"TA是谁、经历过什么、你们怎么相处、
// TA真实说过的话"。这个 store 在手机本地保存每个角色的「传承快照」（每角色最多 3 份），
// 平时完全休眠零注入零额度；换模型时（自动冻结→传承开关自动打开）才在每个新会话开头注入一次。
// 架构定稿：轻量迁移层，不是第二套人格系统——人设/核心记忆/偏好记忆等新模型本来就会从现有系统拿到，
// 这里只冻结"会随时间被覆盖的活数据"（vibe/情感自评）+ 真实对话范例 + 可选的 TA 亲笔信。
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { guardedLocalStorageAdapter } from '../utils/storageFailure.ts';

export interface LegacyExample {
  u: string;
  a: string;
  /** 这条回复当时用户实际可见的心理活动；没有就留空，不由快照推测。 */
  thinking?: string;
  liked?: boolean;
}
export interface LegacyPreference { kind: 'like' | 'dislike'; text: string }

export interface LegacySnapshot {
  id: string;
  ts: number;
  reason: 'auto' | 'manual';       // auto=换模型那一刻自动冻结 / manual=用户手动
  modelLabel: string;              // 当时的通道人话描述（订阅 · xx / API · 连接 · 模型）
  modelKey?: string;               // 归一化的模型名（判断"换通道≠换模型"用）
  temperature?: number;
  vibe?: string;                   // 冻结当时的相处气息
  personaBox?: string;             // 冻结当时TA自己写的人格黑匣子（二一九批：我是谁/我们之间/锚点语）
  personaValues?: Record<string, number>; // 冻结当时的情感自评
  examples: LegacyExample[];       // 6-10 组真实对话往返（你一句+TA一句），喜欢过的优先
  preferences?: LegacyPreference[];// 明确点过的喜欢/不喜欢（含可用的当时心理活动），避免原消息没载入时漏出快照
  dislikeNote?: string;            // 很短的一句负面提示（不喂原回答，防新模型反向模仿）
  letter?: string;                 // TA 亲笔·给未来的自己（手动可选，走角色通道）
}

interface PersonaLegacyState {
  snapshots: Record<string, LegacySnapshot[]>;  // aiId -> 最新在前（自动1份+手动≤3份）
  inheritOn: Record<string, boolean>;           // 传承开关：开着=每个新会话注入一次快照
  injectedConvKey: Record<string, string>;      // aiId -> 最近注入过的会话钥匙（同会话不重复注入）
  injectedTurn: Record<string, number>;         // 二〇三批·A7：注入时的轮次——桥接侧换血(前端convKey不变)后靠轮次horizon补注
  useSnapId: Record<string, string>;            // aiId -> 用户指定"传承用这份"的档id（空=默认用最新）
  addSnapshot: (aiId: string, snap: LegacySnapshot) => void;
  removeSnapshot: (aiId: string, id: string) => void;
  setLetter: (aiId: string, snapId: string, letter: string) => void;
  setInherit: (aiId: string, on: boolean) => void;
  markInjected: (aiId: string, convKey: string, turnN?: number) => void;
  setUseSnap: (aiId: string, id: string) => void;  // id='' 清除指定，回到"默认用最新"
}

export const usePersonaLegacyStore = create<PersonaLegacyState>()(
  persist(
    (set) => ({
      snapshots: {},
      inheritOn: {},
      injectedConvKey: {},
      injectedTurn: {},
      useSnapId: {},
      addSnapshot: (aiId, snap) =>
        set((s) => {
          const list = s.snapshots[aiId] || [];
          // 名额规则（0717定版）：自动档永远只有1份（换模型只是静默覆盖自己）+ 手动档最多3份；
          // 自动档绝不挤掉手动档。覆盖自动档时，旧档上TA写的信自动搬进新档（信=花过额度的珍贵资产，不许丢）。
          let next: LegacySnapshot[];
          let useMap = s.useSnapId;
          if (snap.reason === 'auto') {
            const oldAuto = list.find((x) => x.reason === 'auto');
            const merged = !snap.letter && oldAuto?.letter ? { ...snap, letter: oldAuto.letter } : snap;
            next = [merged, ...list.filter((x) => x.reason === 'manual').slice(0, 3)];
            // 用户之前指定"传承用自动档"→覆盖后跟到新档上（语义上还是同一个位置）
            if (oldAuto && s.useSnapId[aiId] === oldAuto.id) useMap = { ...s.useSnapId, [aiId]: merged.id };
          } else {
            const autos = list.filter((x) => x.reason === 'auto').slice(0, 1);
            next = [...autos, snap, ...list.filter((x) => x.reason === 'manual').slice(0, 2)];
          }
          next.sort((a, b) => b.ts - a.ts);
          return { snapshots: { ...s.snapshots, [aiId]: next }, useSnapId: useMap };
        }),
      removeSnapshot: (aiId, id) =>
        set((s) => {
          const useMap = { ...s.useSnapId };
          if (useMap[aiId] === id) delete useMap[aiId]; // 删掉被指定的档 → 回到"默认用最新"
          return { snapshots: { ...s.snapshots, [aiId]: (s.snapshots[aiId] || []).filter((x) => x.id !== id) }, useSnapId: useMap };
        }),
      setLetter: (aiId, snapId, letter) =>
        set((s) => ({
          snapshots: {
            ...s.snapshots,
            [aiId]: (s.snapshots[aiId] || []).map((x) => (x.id === snapId ? { ...x, letter } : x)),
          },
        })),
      setInherit: (aiId, on) => set((s) => ({ inheritOn: { ...s.inheritOn, [aiId]: on } })),
      markInjected: (aiId, convKey, turnN) => set((s) => ({ injectedConvKey: { ...s.injectedConvKey, [aiId]: convKey }, injectedTurn: { ...(s.injectedTurn || {}), [aiId]: typeof turnN === 'number' ? turnN : 0 } })),
      setUseSnap: (aiId, id) =>
        set((s) => {
          const useMap = { ...s.useSnapId };
          if (id) useMap[aiId] = id; else delete useMap[aiId];
          return { useSnapId: useMap };
        }),
    }),
    {
      name: 'persona-legacy',
      version: 1,
      // 三八五〇批：传承快照/亲笔信是花过额度的珍贵资产，zustand 默认 storage 写满静默吞错
      // =「设置随关App被取消」同病。换带配额回收+确认级上报的适配器，失败有横幅有遥测。
      storage: createJSONStorage(() => guardedLocalStorageAdapter('人格传承')),
    },
  ),
);
