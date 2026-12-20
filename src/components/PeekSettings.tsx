// ── 详细查岗设置（2026-07-10 用户需求）──
// 开了后，这个角色漫游/自动唤醒时会先"看一眼你手机屏幕"再说话：
// 服务器发邮件 → 你 iPhone 的快捷指令自动化(收邮件→截屏→传回服务器) → 角色看图。
// 开关按角色存在服务器(data/peek-roles.json)；查岗密钥(peek.env 的 PEEK_KEY)在本机存 localStorage。
import { useEffect, useState } from 'react';
import { bjShift } from '../utils/bjTime.ts';
import { Copy, Eye, Loader2 } from 'lucide-react';
import { Expl } from './Expl';
import { copyText } from '../utils/clipboard';
import { ROAM_QUIET_DETAILS, ROAM_QUIET_SUMMARY } from './roamSettingsLayout';

// S1配套：导出给"带钥匙调用"的页面共用（quota-line/export-memories 等写触发类接口已挂查岗密钥门禁）
export const KEY_LS = 'peek-key';
// iPhone「获取URL内容」不跟随App当前网页域名：聊天里曾误给不存在的域名。
// 固定到项目已验证可解析、证书有效的HTTPS入口，避免接入密钥经过明文HTTP。
const IPHONE_PEEK_UPLOAD_ORIGIN = 'https://app.example.com';
const CAPTURE_SKIP_LABELS: Record<string, string> = {
  capture_timeout: '90秒内手机没有传回本次截图',
  send_failed: '查岗邮件没有发出去',
  upload_arrived_too_late: '截图回来时本次请求已经过期',
  capture_unreadable_or_too_large: '截图无法安全读取或体积超过限制',
};
const MANUAL_PEEK_SHORTCUT_URL = `shortcuts://run-shortcut?name=${encodeURIComponent('Fall查岗上传')}`;

// 一〇一七批：漫游设置里用户要求删掉「服务器正常，但当前角色开关关闭… · N天前收到截图」这行状态说明（开关本身已表达状态）。
// 只在漫游设置传 showStatusLine={false} 隐藏显示；「空间 → 查手机」诊断页默认仍显示，后端/开关/测试/密钥逻辑全不动。
export function PeekSettings({ aiId, showStatusLine = true }: { aiId: string; showStatusLine?: boolean }) {
  const [key, setKey] = useState(() => localStorage.getItem(KEY_LS) || '');
  const [showKey, setShowKey] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [enabledKnown, setEnabledKnown] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const [lastShotAgeSec, setLastShotAgeSec] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [copyNotice, setCopyNotice] = useState('');
  const [trail, setTrail] = useState<string[]>([]); // 服务器端链路流水：测试失败时展示，一眼看出断在哪一环

  const uploadEndpoint = key.trim()
    ? `${IPHONE_PEEK_UPLOAD_ORIGIN}/api/peek/upload?key=${encodeURIComponent(key.trim())}`
    : '';

  const copyUploadEndpoint = async () => {
    if (!uploadEndpoint) {
      setNote('先到 设置→系统体检与自愈 填一次接入密钥，再回来复制完整截图上传地址');
      return;
    }
    const ok = await copyText(uploadEndpoint);
    setCopyNotice(ok ? '已复制完整地址' : '复制失败');
    window.setTimeout(() => setCopyNotice(''), 1800);
  };

  const fmtTrail = (events: { ts: number; ev: string; note?: string }[]) =>
    events.slice(-8).map((e) => {
      const d = bjShift(e.ts); // 二九三〇批：北京钟
      const hm = `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      return `${hm} ${e.ev}${e.note ? `——${e.note}` : ''}`;
    });

  useEffect(() => {
    // 密钥入口已统一到体检页：这里每次挂载时从 localStorage 取最新值（在体检页填完过来即生效）
    setKey(localStorage.getItem(KEY_LS) || '');
  }, [aiId]);

  useEffect(() => {
    // 配置状态(免密钥) + 该角色开关(要密钥)
    fetch('/api/peek/status').then((r) => r.json()).then((d) => {
      setConfigured(!!d.configured);
      setReason(d.reason || '');
      setLastShotAgeSec(typeof d.lastCaptureAgeSec === 'number'
        ? d.lastCaptureAgeSec
        : typeof d.lastShotAgeSec === 'number' ? d.lastShotAgeSec : null);
    }).catch(() => setConfigured(null));
    const k = localStorage.getItem(KEY_LS) || '';
    if (k) {
      fetch(`/api/peek/roles?key=${encodeURIComponent(k)}`).then((r) => r.json()).then((d) => {
        if (d?.roles) { setEnabled(!!d.roles[aiId]); setEnabledKnown(true); }
      }).catch(() => setEnabledKnown(false));
    } else setEnabledKnown(false);
  }, [aiId]);

  const shotAgeLabel = lastShotAgeSec == null
    ? '还没有可核对的成功截图记录'
    : lastShotAgeSec < 60
      ? `${Math.max(1, Math.round(lastShotAgeSec))}秒前收到截图`
      : lastShotAgeSec < 3600
        ? `${Math.round(lastShotAgeSec / 60)}分钟前收到截图`
        : lastShotAgeSec < 86400
          ? `${Math.round(lastShotAgeSec / 3600)}小时前收到截图`
          : `${Math.round(lastShotAgeSec / 86400)}天前收到截图`;

  const toggle = async () => {
    if (!key.trim()) { setShowKey(true); setNote('先去 设置→系统体检与自愈 填一次接入密钥（全App只在那一处填）'); return; }
    const next = !enabled;
    setEnabled(next); // 先乐观切换，失败再弹回
    setEnabledKnown(true);
    try {
      const r = await fetch(`/api/peek/role?key=${encodeURIComponent(key.trim())}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aiId, enabled: next }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setEnabled(!next); setNote(`⚠️ ${d?.error || '没保存上'}`); }
      else setNote(next ? '已开：TA 漫游/自动唤醒时会先看一眼你的屏幕' : '已关');
    } catch { setEnabled(!next); setNote('⚠️ 网络不通，没保存上'); }
  };

  // 测试：发一封查岗邮件 → 每5秒看服务器收没收到新截图（最多90秒）
  const test = async () => {
    if (!key.trim()) { setShowKey(true); setNote('先填一次查岗密钥'); return; }
    setBusy(true); setTrail([]); setNote('查岗邮件发出去了，等手机截屏传回来…（十几秒到一分钟）');
    try {
      const r = await fetch(`/api/peek/request?key=${encodeURIComponent(key.trim())}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason: 'test', roleId: aiId }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setNote(`⚠️ 发信失败：${d?.error || ''}`); setBusy(false); return; }
      const captureRequestId = typeof d?.captureRequestId === 'string' ? d.captureRequestId : '';
      const t0 = Date.now();
      const timer = setInterval(async () => {
        if (Date.now() - t0 > 90 * 1000) {
          clearInterval(timer); setBusy(false);
          // 失败时把服务器端流水拉下来给用户看：到底是"邮件没发出"还是"手机压根没传"还是"传了但断/坏"
          try {
            const s = await (await fetch('/api/peek/status')).json();
            const recent = (s.events || []).filter((e: any) => e.ts >= t0 - 5000);
            setTrail(fmtTrail(recent.length ? recent : (s.events || [])));
            setNote(recent.some((e: any) => e.ev.includes('中断') || e.ev.includes('不是图片') || e.ev.includes('太小') || e.ev.includes('被拒'))
              ? '⚠️ 手机有动作但没传成，下面的流水写了原因和改法'
              : '⚠️ 90秒里服务器只发了邮件、手机那头毫无动静——多半是自动化没触发。逐一检查：①自动化要选「立即运行」（不是"运行前询问"）；②邮件真的到收件箱了吗（垃圾箱里的不触发！把发件地址加通讯录）；③手机屏幕是亮着解锁的；④快捷指令的请求体选「文件」→「截屏」变量');
          } catch { setNote('⚠️ 90秒没等到截图，且拉不到服务器流水（网络不通？）'); }
          return;
        }
        try {
          const exact = captureRequestId
            ? await (await fetch(`/api/peek/capture/${encodeURIComponent(captureRequestId)}?key=${encodeURIComponent(key.trim())}`, { cache: 'no-store' })).json()
            : null;
          if (exact?.freshness === 'fresh') {
            clearInterval(timer); setBusy(false); setTrail([]);
            const ageSec = Math.max(0, Math.round((Date.now() - Number(exact.capturedAt || Date.now())) / 1000));
            setLastShotAgeSec(ageSec);
            setNote(`✅ 通了！这张截图已精确绑定本次请求，${ageSec}秒前传回服务器`);
            return;
          }
          if (exact?.freshness === 'skipped' || exact?.freshness === 'stale') {
            clearInterval(timer); setBusy(false);
            const why = CAPTURE_SKIP_LABELS[String(exact.skipReason || '')] || '已经过期';
            setNote(`⚠️ 本次截图没有使用（${why}），不会拿旧画面冒充现在`);
            return;
          }
          // 与尚未升级请求账的旧服务器短暂兼容；正式上线后始终走上面的精确请求状态。
          const s = await (await fetch('/api/peek/status')).json();
          if (!captureRequestId && typeof s.lastShotAgeSec === 'number' && s.lastShotAgeSec * 1000 < Date.now() - t0 + 5000 && Date.now() - t0 > 3000) {
            clearInterval(timer); setBusy(false); setTrail([]); setNote(`✅ 通了！截图 ${s.lastShotAgeSec} 秒前传回服务器——查岗链路完整可用`);
          }
        } catch { /* 下一轮 */ }
      }, 5000);
    } catch (e: any) { setNote(`⚠️ ${e?.message || '测试失败'}`); setBusy(false); }
  };

  return (
    <div className="space-y-1.5 pt-0.5">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[12px] text-brown/80"><Eye size={12} className="text-brown-light/50" />iPhone 实时查岗截图</div>
          {configured === false
            ? <div className="text-[9.5px] text-rose-warm/70 leading-relaxed mt-0.5">服务器还没配好：{reason}</div>
            : <Expl text='这是第三条独立链路：开了后 TA 在漫游/随机醒来并自己选择查岗时，服务器发邮件触发 iPhone 快捷指令截屏上传。每张图会先绑定本次捕获请求，迟到或旧画面不会冒充现在；旧版静态快捷指令不用重做。它不是 App 使用记录，也不是安卓 ADB。截图用完即删；后台每10分钟清理超过15分钟的图，并且每48小时全部清仓。' />}
        </div>
        <button
          onClick={toggle}
          className={`shrink-0 w-9 h-5 rounded-full relative transition-colors ${enabled ? 'bg-accent' : 'bg-brown-light/25'}`}
          title="详细查岗开关"
        >
          <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${enabled ? 'left-[18px]' : 'left-0.5'}`} />
        </button>
      </div>
      {configured && showStatusLine && (
        <div className="text-[11px] text-brown/70 dark:text-cream/70 leading-[1.75]">
          {!key
            ? `服务器已配置 · ${shotAgeLabel}；当前设备未填接入密钥，暂时无法读取这个角色的开关`
            : enabledKnown
              ? enabled
                ? `当前角色已开启 · ${shotAgeLabel}`
                : `服务器正常，但当前角色开关关闭，TA不会发起实时截图 · ${shotAgeLabel}`
              : `暂时读不到当前角色开关 · ${shotAgeLabel}`}
        </div>
      )}
      <div className="flex items-center gap-2">
        <button onClick={test} disabled={busy} className="text-[10px] px-2 py-1 rounded-full bg-accent/10 text-accent flex items-center gap-1 disabled:opacity-50">
          {busy ? <Loader2 size={10} className="animate-spin" /> : <Eye size={10} />} 测试查岗
        </button>
        {busy && (
          <a
            href={MANUAL_PEEK_SHORTCUT_URL}
            className="text-[10px] px-2 py-1 rounded-full bg-white/35 dark:bg-white/[0.06] text-brown/70 dark:text-cream/70"
          >
            邮件没触发？手动运行上传
          </a>
        )}
        {/* 二〇一批·用户拍板"接入密钥只在系统体检页一处填"：这里不再放输入框，只指路+显示状态 */}
        <button onClick={() => setShowKey((v) => !v)} className="text-[9.5px] text-brown-light/35 underline underline-offset-2">
          {key ? '密钥已填' : '还没填密钥'}
        </button>
      </div>
      {showKey && (
        <div className="text-[10px] text-brown-light/55 leading-relaxed">
          接入密钥统一在 <span className="text-accent">设置 → 系统体检与自愈</span> 里填（全 App 只这一处），填一次这里自动通用。
        </div>
      )}
      <details className={ROAM_QUIET_DETAILS}>
        <summary className={ROAM_QUIET_SUMMARY}>
          误删了？照这里重建 iPhone 自动化
        </summary>
        <div className="mt-2 space-y-2 text-[10px] leading-[1.75] text-brown-light/65 dark:text-brown-light/55">
          <p>推荐把“截屏上传”做成一个普通快捷指令，邮件自动化只负责运行它。以后误删自动化时不用重新填接口和动作。</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 rounded-lg bg-white/35 dark:bg-black/10 px-2 py-1 break-all select-all">
              {`${IPHONE_PEEK_UPLOAD_ORIGIN}/api/peek/upload?key=${key.trim() ? '••••••' : '未配置'}`}
            </code>
            <button
              type="button"
              disabled={!key.trim()}
              onClick={() => void copyUploadEndpoint()}
              className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-white/45 dark:border-white/10 bg-white/30 dark:bg-black/10 px-2 py-1.5 text-[9.5px] text-brown/75 dark:text-cream/70 disabled:opacity-40"
            >
              <Copy size={10} />{copyNotice || '复制完整地址'}
            </button>
          </div>
          <p>这里固定使用Fall已经验证的HTTPS主机，避免误用不存在的域名，也不让接入密钥经过明文HTTP。后面的 <code>?key=…</code> 必须完整保留；不要换成 <code>/api/phone-usage/upload</code>。</p>
          {!key.trim() && <p className="text-rust/75">这台设备还没有接入密钥。先到“设置 → 系统体检与自愈”填好，再回来一键复制；页面不会把密钥明文展示出来。</p>}
          <div>
            <p className="font-medium text-brown/75 dark:text-cream/70">A．先建普通快捷指令“Fall查岗上传”</p>
            <ol className="list-decimal pl-4 space-y-0.5">
              <li>添加“截屏”。</li>
              <li>添加“调整图像大小”，宽度填 <code>828</code>，高度自动。</li>
              <li>添加“转换图像”，格式选 <code>JPEG</code>。</li>
              <li>添加“获取URL内容”：URL粘贴上面复制的完整地址；方法选<code>POST</code>；请求体选<code>文件</code>；文件变量选“转换后的图像”。URL末尾不要再接蓝色“内容”变量。</li>
              <li>先在快捷指令页面手动点一次运行，把截屏和联网权限都点允许。</li>
            </ol>
          </div>
          <div>
            <p className="font-medium text-brown/75 dark:text-cream/70">B．再建邮件自动化</p>
            <ol className="list-decimal pl-4 space-y-0.5">
              <li>快捷指令 → 自动化 → 新建 → 电子邮件。</li>
              <li>账户选收信的iCloud邮箱；主题包含填 <code>peek</code>；发件人留空，避免地址别名不一致导致永不触发。</li>
              <li>选“立即运行”，动作只加“运行快捷指令”，选择“Fall查岗上传”。</li>
            </ol>
          </div>
          <p>最后回这里点“测试查岗”。测试会真实截取当时亮着且已解锁的屏幕；90秒内出现✅才算整条链恢复。若邮件自动化没响，等待期间点“手动运行上传”，网页会按 Apple 官方的 <code>shortcuts://run-shortcut</code> 方式直接启动“Fall查岗上传”；这次上传会绑定正在等待的前端请求，不会再因 <code>no_pending_request</code> 被丢弃。</p>
        </div>
      </details>
      {note && <div className="text-[10px] text-brown-light/55 leading-relaxed">{note}</div>}
      {trail.length > 0 && (
        <div className="rounded-lg border border-cream-dark/25 dark:border-accent/10 bg-white/40 dark:bg-white/[0.04] px-2 py-1.5 space-y-0.5">
          <div className="text-[9px] text-brown-light/40 uppercase tracking-wider">服务器链路流水</div>
          {trail.map((t, i) => <div key={i} className="text-[9.5px] text-brown-light/60 leading-relaxed">{t}</div>)}
        </div>
      )}
    </div>
  );
}
