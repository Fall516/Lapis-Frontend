import { Component, type ReactNode } from 'react';

// 1106·通话壳的局部错误边界：通话界面出错只关闭通话、回到聊天，不把整个聊天页顶成恢复卡（主控 P2-E）。
export class VoiceCallBoundary extends Component<{ onClose: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { try { this.props.onClose(); } catch { /* 关闭失败也不再抛 */ } }
  render() { return this.state.failed ? null : this.props.children; }
}
