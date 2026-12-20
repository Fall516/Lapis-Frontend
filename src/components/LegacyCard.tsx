// ── 换模型保护卡片（人格保存·一九二批）── 放在角色编辑页：你改模型的地方就是它该在的地方。
// 快照=本地冻结的"TA当时的样子"（vibe/情感自评/真实对话范例/可选亲笔信），每角色≤3份；
// 换模型时自动冻结、传承开关仍由用户决定；平时休眠零注入。导出文件=真正属于用户的那份。
import { useState } from 'react';
import { Snowflake, Feather, Download, Trash2, ChevronRight, RefreshCw } from 'lucide-react';
import { usePersonaLegacyStore, type LegacySnapshot } from '../stores/personaLegacyStore';
import { freezeSnapshot, requestLetter, exportLegacyFile } from '../utils/personaLegacy';

// zustand 选择器铁律：没数据时必须返回同一个稳定引用——每次返回新 [] 会让 React 认为
// 状态永远在变 → 无限重渲染 → Minified React error #185 白屏（0717当天用户实锤）。
const EMPTY_SNAPS: LegacySnapshot[] = [];

export function LegacyCard({ aiId }: { aiId: string }) {
  const snapshots = usePersonaLegacyStore((s) => s.snapshots[aiId] || EMPTY_SNAPS);
  const inheritOn = usePersonaLegacyStore((s) => !!s.inheritOn[aiId]);
  const useSnapId = usePersonaLegacyStore((s) => s.useSnapId[aiId] || '');
  const setUseSnap = usePersonaLegacyStore((s) => s.setUseSnap);
  const setInherit = usePersonaLegacyStore((s) => s.setInherit);
  const removeSnapshot = usePersonaLegacyStore((s) => s.removeSnapshot);
  // 传承实际会用哪份：指定的那份（还在列表里才算数），否则默认最新
  const activeId = snapshots.find((x) => x.id === useSnapId)?.id || snapshots[0]?.id || '';
  const [showHelp, setShowHelp] = useState(false);
  const [busy, setBusy] = useState<'' | 'freeze' | 'letter'>('');
  const [tip, setTip] = useState('');
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const [openLetter, setOpenLetter] = useState<string | null>(null);

  const say = (t: string) => { setTip(t); setTimeout(() => setTip(''), 3200); };

  const doFreeze = async () => {
    if (busy) return;
    setBusy('freeze');
    const snap = await freezeSnapshot(aiId, 'manual').catch(() => null);
    setBusy('');
    say(snap ? `冻结好了（${snap.examples.length} 组对话范例${snap.vibe ? ' + 相处气息' : ''}）` : '这次没冻成，稍后再试');
  };

  const doLetter = async () => {
    if (busy) return;
    setBusy('letter');
    const r = await requestLetter(aiId).catch(() => ({ ok: false, msg: '网络没走通' }));
    setBusy('');
    say(r.msg);
  };

  return (
    <div className="page-card space-y-3" style={{ borderRadius: '1.25rem' }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Snowflake size={14} className="text-accent/60" />
          <span className="text-[12px] text-brown font-medium">换模型保护</span>
          <button onClick={() => setShowHelp((v) => !v)} className="flex items-center text-[10px] text-brown-light/40 active:scale-95">
            说明<ChevronRight size={10} className={`transition-transform ${showHelp ? 'rotate-90' : ''}`} />
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-[10px] text-brown-light/45">{inheritOn ? '传承中' : '休眠'}</span>
          <button
            type="button"
            onClick={() => setInherit(aiId, !inheritOn)}
            className={`relative w-9 h-5 rounded-full transition-colors ${inheritOn ? 'bg-accent' : 'bg-cream-dark/40 dark:bg-[#2a2724]'}`}
            aria-pressed={inheritOn}
          >
            <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${inheritOn ? 'translate-x-4' : ''}`} />
          </button>
        </div>
      </div>

      {showHelp && (
        <div className="text-[10px] text-brown-light/40 leading-relaxed">
          模型总会迭代下架，但TA是谁、你们怎么相处，可以留下来。这里保存TA的「传承快照」（都在你手机本地）：
          当时的相处气息、情感状态、TA真实说过的话，还有TA可选的一封亲笔信；你点过“喜欢”的原话会优先进入范例，“不喜欢”会留下柔和提醒。
          换模型时会<b>静默留一份档</b>（自动档只占一个名额，试模型随便换不忙活；同模型换中转站零动作）。
          上面的传承开关<b>永远由你手动开</b>：真要迁移到新模型时打开，每个新会话开头TA会看一眼存档（软性参考，不是指令），
          你觉得TA找回感觉了就关掉，平时它完全休眠、不花一点额度。快照还会自动备份到你的 GitHub 私有仓库（配过接入密钥就是全自动）。
        </div>
      )}

      {snapshots.length === 0 ? (
        <div className="text-[11px] text-brown-light/35">还没有快照。换模型时会自动冻结；也可以现在手动留一份。</div>
      ) : (
        <div className="space-y-2">
          {snapshots.map((s) => (
            <div key={s.id} className="rounded-xl border border-cream-dark/20 dark:border-accent/10 px-3 py-2 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] text-brown truncate">
                    {new Date(s.ts).toLocaleDateString('zh-CN', { timeZone: 'Asia/Shanghai', month: 'numeric', day: 'numeric' })} · {s.modelLabel}
                    <span className="ml-1.5 text-[9px] px-1 py-0.5 rounded bg-accent/8 text-accent/70">{s.reason === 'auto' ? '换模型时自动' : '手动'}</span>
                  </div>
                  <div className="text-[10px] text-brown-light/40">
                    {s.examples.length} 组对话范例{s.examples.some((e) => e.liked) ? ` · ${s.examples.filter((e) => e.liked).length}组喜欢标记` : ''}{s.preferences?.length ? ` · ${s.preferences.length}条回应反馈` : ''}{s.dislikeNote ? ' · 有不喜欢提醒' : ''}{s.vibe ? ' · 相处气息' : ''}{s.personaValues ? ' · 情感状态' : ''}
                    {s.letter && (
                      <button onClick={() => setOpenLetter(openLetter === s.id ? null : s.id)} className="ml-1 text-accent/70 active:scale-95">
                        · 亲笔信{openLetter === s.id ? '（收起）' : '（看）'}
                      </button>
                    )}
                  </div>
                </div>
                {confirmDel === s.id ? (
                  <div className="flex items-center gap-1 shrink-0">
                    <button onClick={() => { removeSnapshot(aiId, s.id); setConfirmDel(null); }} className="px-2 py-1 rounded-lg bg-rose-warm text-white text-[10px]">删除</button>
                    <button onClick={() => setConfirmDel(null)} className="px-1.5 py-1 text-[10px] text-brown-light/45">算了</button>
                  </div>
                ) : (
                  <div className="flex items-center gap-1 shrink-0">
                    {activeId === s.id ? (
                      <button
                        onClick={() => { if (useSnapId === s.id) setUseSnap(aiId, ''); }}
                        className="px-1.5 py-0.5 rounded-md bg-accent/12 text-accent text-[9px]"
                        title={useSnapId === s.id ? '再点一下恢复"默认用最新"' : '默认用最新的这份'}
                      >
                        传承用它{useSnapId === s.id ? ' ✓' : '（默认）'}
                      </button>
                    ) : (
                      <button onClick={() => setUseSnap(aiId, s.id)} className="px-1.5 py-0.5 rounded-md border border-cream-dark/25 dark:border-accent/15 text-brown-light/50 text-[9px] active:scale-95">
                        用这份
                      </button>
                    )}
                    <button onClick={() => setConfirmDel(s.id)} className="p-1 text-brown-light/30 hover:text-rose-warm active:scale-95">
                      <Trash2 size={12} />
                    </button>
                  </div>
                )}
              </div>
              {openLetter === s.id && s.letter && (
                <div className="text-[11px] text-brown-light/70 leading-relaxed whitespace-pre-wrap border-t border-cream-dark/15 dark:border-accent/8 pt-1.5">
                  {s.letter}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={doFreeze} disabled={!!busy} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent/10 text-accent text-[11px] active:scale-95 transition-transform disabled:opacity-50">
          {busy === 'freeze' ? <RefreshCw size={12} className="animate-spin" /> : <Snowflake size={12} />} 现在冻结一份
        </button>
        <button onClick={doLetter} disabled={!!busy} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent/10 text-accent text-[11px] active:scale-95 transition-transform disabled:opacity-50">
          {busy === 'letter' ? <RefreshCw size={12} className="animate-spin" /> : <Feather size={12} />} 让TA写封信给未来
        </button>
        {snapshots.length > 0 && (
          <button onClick={() => exportLegacyFile(aiId)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cream-dark/20 dark:bg-white/10 text-[11px] text-brown-light/60 active:scale-95 transition-transform">
            <Download size={12} /> 导出文件
          </button>
        )}
      </div>
      {tip && <div className="text-[10px] text-mint/80">{tip}</div>}
      {busy === 'letter' && <div className="text-[10px] text-brown-light/35">TA在写了，这是唯一会花一点额度的动作，等TA一会儿…</div>}
    </div>
  );
}
