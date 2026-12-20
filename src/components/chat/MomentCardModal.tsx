// 二二〇〇批·聊天时刻卡片弹窗（懒加载分包，聊天主包零增重）。
// 长按消息→「存成卡片」进来：即时把这句话画成一张奶油纸纪念卡，预览后两条去向——
// ①存进收藏室（keepImage，与相册同一套账，记忆文件夹→收藏能翻到）；
// ②系统分享/下载（iPhone 走分享面板可直接存相册）。零服务器、零模型、零提示词触碰。
// 二四四〇批·对话卡：聊天入口可勾「带上上一句」，一问一答连成一张卡（上一句在前，
// 名签分段）；收藏室入口没有上下文，不传 prev 开关不出现，原单句卡逐字节不变。
// 二五五〇批·多选合卡：多选模式选2-6条→group 入参直接给全序列，画同一套分段卡；
// group 模式下「带上上一句」开关不出现（序列已是用户亲选）。
import { useEffect, useState } from 'react';
import { BookHeart, Share2, Loader2 } from 'lucide-react';
import { paintMomentCardWithStickers as paintMomentCard } from '../../utils/stickerCard';
import { buildDuoCardSegments, buildGroupCardSegments, buildMomentCardText, duoCardTitle, groupCardTitle, momentCardHasInnerVoice, momentCardHasThinking } from '../../utils/momentCardText';
import { keepImage } from '../../utils/keptImages';
import { shareOrDownloadImage } from '../../utils/shareImage';
import { TopToast } from '../TopToast';

// 二三三〇批：入参放宽成结构子集——聊天传完整 Message，收藏室句子页传收藏条目，同一张卡两处入口。
export interface MomentCardSourceMessage {
  id: string;
  content?: string;
  timestamp: number;
  role?: string;
  aiId?: string;
  receipts?: string[];
  thinking?: string;
  innerVoice?: string;
}

export interface MomentCardPrev {
  message: MomentCardSourceMessage;
  name: string;
  accent: string;
}

export function MomentCardModal({ message, name, accent, prev, group, onClose }: {
  message: MomentCardSourceMessage;
  name: string;
  accent: string;
  prev?: MomentCardPrev | null;
  /** 二五五〇批·多选合卡：给了≥2条就走全序列分段卡，message 仍传最后一条当账目锚。 */
  group?: MomentCardPrev[] | null;
  onClose: () => void;
}) {
  const [dataUrl, setDataUrl] = useState('');
  const [err, setErr] = useState('');
  const [toast, setToast] = useState('');
  const [busy, setBusy] = useState<'' | 'keep' | 'share'>('');
  const [withPrev, setWithPrev] = useState(false);
  const [includeThinking, setIncludeThinking] = useState(true);
  const [includeInnerVoice, setIncludeInnerVoice] = useState(true);
  const isGroup = Array.isArray(group) && group.length >= 2;
  // 上一句清洗后有正文才让开关现身（纯小注/纯协议的上一句带不进卡）；合卡模式没有这个开关。
  const prevUsable = !isGroup && !!(prev && buildMomentCardText(prev.message));
  const optionMessages = isGroup ? group!.map((item) => item.message) : [message, ...(prev ? [prev.message] : [])];
  const hasThinking = optionMessages.some(momentCardHasThinking);
  const hasInnerVoice = optionMessages.some(momentCardHasInnerVoice);
  const contentOptions = { includeThinking, includeInnerVoice };

  useEffect(() => {
    let cancelled = false;
    setDataUrl('');
    const draw = async () => {
    try {
      if (isGroup) {
        const segs = buildGroupCardSegments(group!, contentOptions);
        if (!segs) { setErr('选中的话里可入卡的不足两句'); return; }
        setErr('');
        const url = await paintMomentCard({
          name: groupCardTitle(group!.map((g) => g.name)),
          accent,
          text: '',
          timestamp: message.timestamp,
          segments: segs,
        });
        if (!cancelled) setDataUrl(url);
        return;
      }
      const duo = withPrev && prev
        ? buildDuoCardSegments(
            { message: prev.message, name: prev.name, accent: prev.accent },
            { message, name, accent },
            contentOptions,
          )
        : null;
      if (duo) {
        setErr('');
        const url = await paintMomentCard({
          name: duoCardTitle(prev!.name, name),
          accent,
          text: '',
          timestamp: message.timestamp,
          segments: duo,
        });
        if (!cancelled) setDataUrl(url);
        return;
      }
      const text = buildMomentCardText(message, contentOptions);
      if (!text) { setErr('这条消息没有可入卡的内容'); return; }
      setErr('');
      const url = await paintMomentCard({ name, accent, text, timestamp: message.timestamp });
      if (!cancelled) setDataUrl(url);
    } catch {
      if (!cancelled) setErr('这张卡没画出来，可能有表情图片未加载。稍后再试一次');
    }
    };
    void draw();
    return () => { cancelled = true; };
  }, [message, name, accent, prev, withPrev, group, isGroup, includeThinking, includeInnerVoice]);

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 2000); };

  const keepToAlbum = async () => {
    if (!dataUrl || busy) return;
    setBusy('keep');
    try {
      const isDuo = withPrev && prevUsable;
      const optionSuffix = `${includeThinking ? 'thinking' : 'no-thinking'}-${includeInnerVoice ? 'voice' : 'no-voice'}`;
      // 单句/对话/合卡三种形态各占一个位（id 形态不同）；同形态重复存天然去重。
      const id = isGroup
        ? `moment-card-multi-${group![0].message.id}-${message.id}-${optionSuffix}`
        : isDuo ? `moment-card-duo-${prev!.message.id}-${message.id}-${optionSuffix}` : `moment-card-${message.id}-${optionSuffix}`;
      const r = await keepImage({
        id,
        src: dataUrl,
        ts: message.timestamp,
        aiId: message.aiId || 'companion',
        source: '时刻卡片',
        note: buildMomentCardText(message, contentOptions).slice(0, 40),
      });
      flash(r.ok ? '已存进收藏室（记忆 → 收藏）' : '没存上，请再试一次');
    } finally { setBusy(''); }
  };

  // 二七一〇批：分享/下载管线抽去 utils/shareImage 与相册大图共用（行为不变：面板优先、下载兜底）。
  const shareOrDownload = async () => {
    if (!dataUrl || busy) return;
    setBusy('share');
    try {
      const r = await shareOrDownloadImage(dataUrl, '时刻', message.timestamp);
      if (r === 'downloaded') flash('已开始下载');
      else if (r === 'failed') flash('这次没能分享出去');
    } finally { setBusy(''); }
  };

  return (
    <div className="fixed inset-0 z-[72] flex items-center justify-center pgy-overlay" onClick={onClose}>
      <div className="absolute inset-0" />
      <div className="relative w-[min(92vw,420px)] m-4 flex flex-col items-center gap-3" onClick={(e) => e.stopPropagation()}>
        {err ? (
          <div className="modal-sheet rounded-2xl px-5 py-4 border modal-line text-[13px] text-brown/80">{err}</div>
        ) : dataUrl ? (
          <img src={dataUrl} alt="时刻卡片预览" className="w-full rounded-2xl shadow-2xl max-h-[62vh] object-contain" />
        ) : (
          <div className="py-16"><Loader2 size={22} className="animate-spin text-cream/80" /></div>
        )}
        {!err && (prevUsable || hasThinking || hasInnerVoice) && (
          <div className="w-full rounded-2xl bg-white/90 dark:bg-[#2a2622]/90 px-3.5 py-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-brown dark:text-cream">
            {prevUsable && (
              <label className="flex items-center gap-2 cursor-pointer min-w-0">
                <input type="checkbox" checked={withPrev} onChange={(event) => setWithPrev(event.target.checked)} className="accent-[var(--color-accent)]" />
                <span>显示上一句我说的话</span>
              </label>
            )}
            {hasThinking && (
              <label className="flex items-center gap-2 cursor-pointer min-w-0">
                <input type="checkbox" checked={includeThinking} onChange={(event) => setIncludeThinking(event.target.checked)} className="accent-[var(--color-accent)]" />
                <span className="text-brown-light/65 dark:text-cream/60">显示 thinking</span>
              </label>
            )}
            {hasInnerVoice && (
              <label className="flex items-center gap-2 cursor-pointer min-w-0">
                <input type="checkbox" checked={includeInnerVoice} onChange={(event) => setIncludeInnerVoice(event.target.checked)} className="accent-[var(--color-accent)]" />
                <span className="text-brown-light/65 dark:text-cream/60">显示心声</span>
              </label>
            )}
          </div>
        )}
        {dataUrl && !err && (
          <div className="flex gap-2 w-full">
            <button onClick={keepToAlbum} disabled={!!busy}
              className="flex-1 py-2.5 rounded-xl bg-white/90 dark:bg-[#2a2622]/90 text-brown dark:text-cream text-[13px] flex items-center justify-center gap-1.5 disabled:opacity-60">
              {busy === 'keep' ? <Loader2 size={14} className="animate-spin" /> : <BookHeart size={14} />}存进收藏室
            </button>
            <button onClick={shareOrDownload} disabled={!!busy}
              className="flex-1 py-2.5 rounded-xl bg-accent text-white text-[13px] flex items-center justify-center gap-1.5 disabled:opacity-60">
              {busy === 'share' ? <Loader2 size={14} className="animate-spin" /> : <Share2 size={14} />}分享 / 存到手机
            </button>
          </div>
        )}
        <button onClick={onClose} className="text-[12px] text-cream/85 py-1 px-4">关闭</button>
        <TopToast message={toast} />
      </div>
    </div>
  );
}
