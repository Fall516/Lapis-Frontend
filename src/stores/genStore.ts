import { create } from 'zustand';

// 板块生成的全局状态：按 `${aiId}:${moduleKey}` 记"正在生成"。
// 提到全局(而非按钮局部 state)是为了：①切走板块页/切后台再回来，转圈仍在 ②不同板块/不同角色可**并行**生成(各自一个 key)——像聊天多角色并行那样。
interface GenState {
  active: Record<string, boolean>;
  start: (key: string) => void;
  end: (key: string) => void;
  isActive: (key: string) => boolean;
}

export const useGenStore = create<GenState>((set, get) => ({
  active: {},
  start: (key) => set((s) => ({ active: { ...s.active, [key]: true } })),
  end: (key) => set((s) => { const a = { ...s.active }; delete a[key]; return { active: a }; }),
  isActive: (key) => !!get().active[key],
}));

export const genKey = (aiId: string, moduleKey: string) => `${aiId}:${moduleKey}`;
