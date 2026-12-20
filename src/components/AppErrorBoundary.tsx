import React from 'react';
import { useAppStore } from '../stores/appStore';
import { reloadWhenServerReady } from '../utils/reloadRecovery';
import { attemptStaleChunkRecovery } from '../utils/staleChunkRecovery';
import { hasInFlightWork } from '../utils/inFlightWork';

interface State {
  error: string;
  resetKey?: string;
  chunkLike?: boolean;
  autoRecovering?: boolean;
}

interface Props {
  children: React.ReactNode;
  resetKey?: string;
}

// 分包加载失败＝旧页面引用的 JS 没取到。指纹正则与 clientErrorReport 的①号抑制、
// lazySafe 的归一错误共用同一条——改一处必须三处同步，二八七〇批测试锁的就是这个。
// 注意：getDerivedStateFromError 与 componentDidCatch 两处必须保持同一份字面量正则
// （二八七〇批契约测试按「if 斜杠正则 i.test(msg)」源码形态原样提取）。
// 静默换版最多等这么久；探活卡顿不能把页面挂死在过渡卡上，超时退回原手动恢复卡。
const AUTO_RECOVERY_WATCHDOG_MS = 10_000;

export class AppErrorBoundary extends React.Component<Props, State> {
  state: State = { error: '', resetKey: this.props.resetKey };
  private unmounted = false;
  private recoveryWatchdog: number | undefined;

  static getDerivedStateFromError(err: unknown): Partial<State> {
    const message = err instanceof Error ? err.message : String(err || '页面出错了');
    // 一〇二六批：分包换代失败先按「静默换版中」渲染安静卡；componentDidCatch 的
    // 尝试若判否，再切回原「崩了一下」恢复卡与顶部手动横幅。其它错误不受影
    // 响，首帧就是原卡。
    const chunkLike = /module script failed|dynamically imported module|ChunkLoadError|Loading chunk|_result\.default/i.test(message);
    return { error: message, chunkLike, autoRecovering: chunkLike };
  }

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    return props.resetKey !== state.resetKey ? { error: '', resetKey: props.resetKey, chunkLike: false, autoRecovering: false } : null;
  }

  componentDidCatch(err: unknown) {
    console.error('[AppErrorBoundary]', err);
    const msg = err instanceof Error ? err.message : String(err || '');
    // 分包加载失败＝旧页面引用的 JS 没取到。
    // 二八七〇批：补 _result.default 指纹——WebKit 上懒加载模块「解析成功但导出为空」的渲染崩溃
    // （lazySafe 已在源头防住新包；这里兜的是任何漏网的同类形态，语义同属分包换代失败）。
    if (/module script failed|dynamically imported module|ChunkLoadError|Loading chunk|_result\.default/i.test(msg)) {
      // 一〇二六批：先走静默换版——只有服务器入口哈希真的换了、健康+入口 HEAD 全过、
      // 本会话没对这个入口自动换过、用户没在输入、且没有任何在途工作（流式回复/待发件箱/
      // 固定群聊格/录音/附件/手动压缩/换窗，见 inFlightWork）时，才同标签 replace 取新版
      // （返回证据保留→不重播开屏；currentPage/草稿持久档→落地原页不丢稿）。
      // 这是「自动调用绝不 replace」红线（reloadRecovery/lazySafe 头注）的唯一例外：
      // 仅限已确认部署换代、服务器健康、无在途工作、无输入焦点的一次性同标签换版。
      // 任一闸不过即返回 false：原样退回「只亮提示、用户亲手点才导航」的手动链路。
      void attemptStaleChunkRecovery({ hasInFlightWork }).then((navigating) => {
        if (navigating || this.unmounted) return;
        this.setState({ autoRecovering: false });
        void reloadWhenServerReady({ guardKey: 'chunk-reload-ts' });
      });
      window.clearTimeout(this.recoveryWatchdog);
      this.recoveryWatchdog = window.setTimeout(() => {
        if (this.unmounted || !this.state.autoRecovering) return;
        this.setState({ autoRecovering: false });
        void reloadWhenServerReady({ guardKey: 'chunk-reload-ts' });
      }, AUTO_RECOVERY_WATCHDOG_MS);
    }
  }

  componentDidMount() {
    this.unmounted = false;
  }

  componentWillUnmount() {
    this.unmounted = true;
    window.clearTimeout(this.recoveryWatchdog);
  }

  private goHome = () => {
    try { useAppStore.getState().setPage('home'); } catch { /* ignore */ }
    this.setState({ error: '', autoRecovering: false, chunkLike: false });
  };

  private reload = async () => {
    const ok = await reloadWhenServerReady({ force: true, guardKey: 'chunk-reload-ts' });
    if (!ok) this.setState({ error: '网络还没恢复，当前页面已替你保留；稍后再点一次“重新加载”。' });
  };

  private clearCache = async () => {
    try {
      localStorage.removeItem('chunk-reload-once');
      localStorage.removeItem('pgy-chunk-reload-at');
      sessionStorage.removeItem('chunk-reload-ts');
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
    } catch { /* ignore */ }
    const ok = await reloadWhenServerReady({ force: true, guardKey: 'chunk-reload-ts' });
    if (!ok) this.setState({ error: '缓存已经清好，但网络还没恢复；当前页面不会白屏，恢复后会自动再试。' });
  };

  render() {
    if (!this.state.error) return this.props.children;
    // 静默换版在途：给用户看的是「正在取新版」的过渡卡而不是崩溃卡；探活/守卫判否后
    // autoRecovering 回落 false，下面原有的三键恢复卡原样接管。
    if (this.state.autoRecovering) {
      return (
        <div data-pgy-recovery-surface="error" className="h-full flex items-center justify-center bg-cream dark:bg-[#151311] p-6">
          <div className="w-full max-w-sm rounded-2xl border border-brown-light/15 dark:border-accent/15 bg-white/70 dark:bg-[#1c1a17]/70 backdrop-blur-xl p-5 space-y-3 text-center">
            <div className="text-[11px] tracking-[0.24em] uppercase text-brown-light/40 font-display">Updating</div>
            <div className="font-serif text-[18px] text-brown dark:text-[#f2ead9]">正在为你取新版页面</div>
            <p className="text-[12px] leading-relaxed text-brown-light/60">
              检测到刚换过版本，几秒就好。聊天、记忆和写到一半的草稿都在。
            </p>
          </div>
        </div>
      );
    }
    return (
      <div data-pgy-recovery-surface="error" className="h-full flex items-center justify-center bg-cream dark:bg-[#151311] p-6">
        <div className="w-full max-w-sm rounded-2xl border border-brown-light/15 dark:border-accent/15 bg-white/70 dark:bg-[#1c1a17]/70 backdrop-blur-xl p-5 space-y-4 text-center">
          <div className="text-[11px] tracking-[0.24em] uppercase text-brown-light/40 font-display">Page paused</div>
          <div className="font-serif text-[18px] text-brown dark:text-[#f2ead9]">这个页面刚才崩了一下</div>
          <p className="text-[12px] leading-relaxed text-brown-light/60">
            不会清你的聊天和记忆。可以先回首页，或者刷新；如果一直白屏，再清一次页面缓存。
          </p>
          <div className="text-[10px] text-brown-light/35 break-words max-h-16 overflow-auto">{this.state.error}</div>
          <div className="grid grid-cols-3 gap-2">
            <button onClick={this.goHome} className="py-2 rounded-xl bg-accent/12 text-accent text-[12px]">回首页</button>
            <button onClick={this.reload} className="py-2 rounded-xl bg-brown/10 text-brown dark:text-[#f2ead9] text-[12px]">刷新</button>
            <button onClick={this.clearCache} className="py-2 rounded-xl bg-rose-warm/12 text-rose-warm text-[12px]">清缓存</button>
          </div>
        </div>
      </div>
    );
  }
}
