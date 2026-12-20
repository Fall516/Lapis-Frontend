import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './themeMintPolish.css';
import './motion.css';
import { StarlightConstellation, type FallDatum } from './components/StarlightConstellation';

const data: FallDatum[] = [
  { id: 'culture', label: '文化', value: 196, color: '#bda6dc', detail: '196 条示例记忆', children: [
    { id: 'c1', label: '一起看完的那部电影', value: 1, detail: '我们在雨天把结局又看了一遍。' },
    { id: 'c2', label: '想去的展览', value: 1, detail: '答应过要一起看那场夜间展。' },
    { id: 'c3', label: '她喜欢的歌单', value: 1, detail: '开车时会循环的几首歌。' },
    { id: 'c4', label: '旧书店', value: 1, detail: '那本夹着车票的诗集。' },
    { id: 'c5', label: '电影票根', value: 1, detail: '第一次一起看的午夜场。' },
  ] },
  { id: 'emotion', label: '情感', value: 154, color: '#e7b5c6', detail: '154 条示例记忆', children: [
    { id: 'e1', label: '被认真接住的时刻', value: 1, detail: '她没有催促，只是陪在身边。' },
    { id: 'e2', label: '和好的暗号', value: 1, detail: '一句只有彼此知道的话。' },
  ] },
  { id: 'shared', label: '共同经历', value: 132, color: '#9fc9d5', detail: '132 条示例记忆', children: [
    { id: 's1', label: '海边旅行', value: 1, detail: '凌晨一起等天亮。' },
    { id: 's2', label: '第一次做饭', value: 1, detail: '盐放多了，还是全部吃完。' },
  ] },
  { id: 'life', label: '生活', value: 108, color: '#a8d3bd', detail: '108 条示例记忆', children: [
    { id: 'l1', label: '周末早餐', value: 1, detail: '牛奶总要温一点。' },
  ] },
  { id: 'nature', label: '自然', value: 79, color: '#e7d38f', detail: '79 条示例记忆', children: [
    { id: 'n1', label: '那场流星雨', value: 1, detail: '许愿的时候没有闭眼。' },
  ] },
  { id: 'other', label: '其他', value: 60, color: '#e7b39b', detail: '60 条示例记忆', children: [
    { id: 'o1', label: '没说完的小事', value: 1, detail: '以后想起来再补上。' },
  ] },
];

function Preview() {
  const params = new URLSearchParams(location.search);
  const night = params.get('starlightTheme') === 'night';
  const mobile = params.get('mobile') === '1';
  const embed = params.get('embed') === '1';
  const scenario = params.get('scenario') || 'short';
  const palette = params.get('palette') || 'blue';
  const previewData = scenario === 'empty' ? [] : data.map((category, index) => {
    if (index !== 0) return category;
    const extra = scenario === 'batch' ? Array.from({ length: 10 }, (_, i) => ({
      id: `extra-${i}`, label: ['湖边散步', '雨后的街角', '周日咖啡', '车窗外的晚霞', '山顶的风', '一起做的晚饭', '春天的来信', '老家的院子', '路边花店', '某个普通清晨'][i],
      value: 1, detail: '这是一段用于检查飞种换批和逐颗退场的示例文字。',
    })) : [];
    return { ...category, children: [...(category.children || []).map((record, i) => i === 0 && scenario === 'long' ? {
      ...record, detail: Array.from({ length: 18 }, (_, paragraph) => `${paragraph + 1}．那天我们沿着河岸慢慢走，风吹过树梢，也吹散了一整天的疲惫。你说想把这些普通的时刻记下来，等以后再一起翻看。`).join('\n'),
    } : record), ...extra] };
  });
  useEffect(() => {
    if (!embed) return;
    const frame = requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[aria-label="放大进入完整3D记忆宇宙"]')?.click());
    return () => cancelAnimationFrame(frame);
  }, [embed]);
  document.documentElement.classList.toggle('dark', night);
  const blueTheme = night
    ? { page: '#030817', deep: '#0b1530', accent: '#86b9ff', ambientA: '#54bad6', ambientB: '#718ee8', ambientC: '#b18ada', ink: '#eef4ff' }
    : { page: '#eefbfc', deep: '#c9edf3', accent: '#58a8c9', ambientA: '#68c9c8', ambientB: '#7ab6e8', ambientC: '#ad9fe5', ink: '#28415e' };
  const theme = palette === 'rose'
    ? (night ? { page: '#190b18', deep: '#291323', accent: '#dea8c6', ambientA: '#d192b3', ambientB: '#a994d1', ambientC: '#d8ad9f', ink: '#fae9f2' }
      : { page: '#fff1f6', deep: '#f1d6e5', accent: '#bd83ac', ambientA: '#e6b6ca', ambientB: '#c5b0e0', ambientC: '#edc0b2', ink: '#603c55' })
    : blueTheme;
  const root = document.documentElement;
  root.style.setProperty('--color-cream', theme.page);
  root.style.setProperty('--color-cream-dark', theme.deep);
  root.style.setProperty('--color-accent', theme.accent);
  root.style.setProperty('--color-ambient-a', theme.ambientA);
  root.style.setProperty('--color-ambient-b', theme.ambientB);
  root.style.setProperty('--color-ambient-c', theme.ambientC);
  return <main style={{ minHeight: '100vh', padding: mobile ? '0' : '32px', background: theme.page, color: theme.ink }}>
    <div style={{ width: embed ? '100%' : mobile ? 390 : undefined, maxWidth: embed ? undefined : mobile ? 390 : 1180, margin: '0 auto' }}>
      <header style={{ display: embed ? 'none' : 'flex', justifyContent: 'space-between', alignItems: 'end', marginBottom: 14 }}>
        <div><h1 style={{ margin: 0, letterSpacing: '.22em', fontSize: 26, fontWeight: 400 }}>FALL COSMOS</h1><p style={{ opacity: .66, fontSize: 12 }}>本地外观预览 · 全部为示例数据 · 点击星球，再点飞种直接阅读。</p></div>
        <span style={{ opacity: .58, fontSize: 12 }}>{night ? '黑夜' : '白天'}</span>
      </header>
      <section style={{ borderRadius: 32, overflow: 'hidden', boxShadow: night ? '0 34px 90px rgba(0,0,0,.56)' : '0 34px 90px rgba(57,87,112,.22)' }}>
        <StarlightConstellation items={previewData} center={scenario === 'empty' ? 0 : 729} centerSub="示例记忆总量" accent={theme.accent} className={mobile ? 'h-[760px]' : 'h-[680px]'} caption="点击最大的文化星球，查看示例条目" />
      </section>
    </div>
  </main>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Preview /></StrictMode>);
