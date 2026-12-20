import { Component, type ReactNode } from 'react';
import { reloadWhenServerReady } from '../../utils/reloadRecovery';
import type { Message } from '../../types';

interface Props {
  message: Message;
  onLongPress?: (excerpt: string) => void;
  children: ReactNode;
}
interface State { failed: boolean; chunkFailed: boolean; reloadWaiting: boolean; message: Message }

function rawMessage(message: Message): string {
  try { return JSON.stringify(message, null, 2); }
  catch { return typeof message.content === 'string' ? message.content : '原始消息仍保留在聊天记录中。'; }
}

export class MessageRenderBoundary extends Component<Props, State> {
  state: State = { failed: false, chunkFailed: false, reloadWaiting: false, message: this.props.message };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    const message = error instanceof Error ? error.message : String(error || '');
    return { failed: true, chunkFailed: /module script failed|dynamically imported module|ChunkLoadError|Loading chunk|_result\.default/i.test(message) };
  }

  componentDidCatch() {
    if (this.state.chunkFailed) void reloadWhenServerReady({ guardKey: 'chunk-reload-ts' });
  }

  private retry = async () => {
    if (!this.state.chunkFailed) { this.setState({ failed: false }); return; }
    const ok = await reloadWhenServerReady({ force: true, guardKey: 'chunk-reload-ts' });
    if (!ok) this.setState({ reloadWaiting: true });
  };

  static getDerivedStateFromProps(props: Props, state: State): Partial<State> | null {
    const before = state.message, after = props.message;
    const changed = before.id !== after.id || before.content !== after.content || before.images !== after.images
      || before.thinking !== after.thinking || before.innerVoice !== after.innerVoice
      || before.receipts !== after.receipts || before.silentDetails !== after.silentDetails;
    return changed ? { failed: false, chunkFailed: false, reloadWaiting: false, message: after } : null;
  }

  // main.tsx's React onCaughtError hook reports this through the existing bounded ledger.
  render() {
    if (!this.state.failed) return this.props.children;
    const { message, onLongPress } = this.props;
    return <div data-message-render-error role="status" className="chat-system-notice max-w-full p-3 text-sm">
      <p>这条消息暂时无法显示，聊天记录已保留。</p>
      <div className="mt-2 flex gap-3 text-accent">
        <button type="button" onClick={this.retry}>{this.state.chunkFailed ? '重新加载页面' : '重试显示'}</button>
        {onLongPress && <button type="button" onClick={() => onLongPress(typeof message.content === 'string' ? message.content : '')}>消息操作</button>}
      </div>
      {this.state.reloadWaiting && <p className="mt-2 text-xs">网络还没恢复，消息仍在；稍后再试。</p>}
      <details className="mt-2 text-xs">
        <summary>查看原始消息</summary>
        <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-all select-text">{rawMessage(message)}</pre>
      </details>
    </div>;
  }
}
