// 内容主题划分（日记 / 碎碎念用）：免 token 的本地关键词启发，把自由文本粗分到几个人格化主题。
// 像记忆中心的 tab 一样按“内容”而不是数量来分。分不清的归“其他”，不硬塞，避免误导。
export type ContentTheme = 'mood' | 'life' | 'miss' | 'think' | 'other';

export const CONTENT_THEMES: { id: ContentTheme; label: string; color: string }[] = [
  { id: 'mood',  label: '心绪', color: '#f0aec0' }, // 情绪感受
  { id: 'miss',  label: '思念', color: '#cbb4e6' }, // 想念/关系
  { id: 'think', label: '感悟', color: '#a6cbe8' }, // 思考/成长
  { id: 'life',  label: '日常', color: '#a8dcc0' }, // 吃睡工作生活
  { id: 'other', label: '其他', color: '#d9c7a8' }, // 兜底
];

// 关键词表：命中越多分越高。心绪/思念/感悟优先于日常（同分时先判者胜）。
const KW: Record<Exclude<ContentTheme, 'other'>, string[]> = {
  mood: ['开心', '高兴', '快乐', '难过', '伤心', '孤独', '焦虑', '害怕', '担心', '生气', '委屈', 'emo', '累', '疲惫', '烦', '哭', '笑', '情绪', '心情', '幸福', '温暖', '失落', '低落', '紧张', '兴奋', '喜欢', '讨厌', '安心', '踏实', '心疼', '感动'],
  miss: ['想你', '想念', '思念', '想他', '想她', '想TA', '想ta', '见面', '一起', '陪', '抱抱', '拥抱', '等你', '等他', '等她', '牵挂', '惦记', '分开', '离开', '距离', '好想', '在一起', '陪着'],
  think: ['觉得', '也许', '或许', '其实', '明白', '懂了', '成长', '意义', '人生', '未来', '梦想', '目标', '思考', '想通', '道理', '原来', '应该', '值得', '选择', '改变', '坚持', '相信', '希望', '感悟'],
  life: ['吃', '喝', '睡', '起床', '上班', '下班', '工作', '学习', '上课', '考试', '天气', '下雨', '出门', '回家', '买', '逛', '做饭', '散步', '运动', '游戏', '看剧', '电影', '早餐', '午饭', '晚饭', '咖啡', '奶茶', '周末', '打扫', '洗澡'],
};

export function classifyTheme(text: string): ContentTheme {
  const t = text || '';
  let best: ContentTheme = 'other';
  let bestN = 0;
  (['mood', 'miss', 'think', 'life'] as const).forEach((k) => {
    let n = 0;
    for (const w of KW[k]) if (t.includes(w)) n++;
    if (n > bestN) { bestN = n; best = k; }
  });
  return best;
}
