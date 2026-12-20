import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { ChevronDown, Grip, LockKeyhole, PanelTopClose, PanelTopOpen, X } from 'lucide-react';
import { useAppStore } from '../../stores/appStore';
import type { Message } from '../../types';
import { stripDisplayProtocols } from '../../utils/stripDisplay';
import { gameOverlayBridge, parseNativeGameOverlayMessage } from '../../utils/gameOverlay';
import { RoleAvatar } from '../RoleAvatar';
import { MessageInput } from './MessageInput';

type Props = {
  messages: Message[];
  streamingContent?: ReactNode;
  isStreaming: boolean;
  isConnected: boolean;
  inRoom: boolean;
  onSend: (text: string, files?: File[]) => void | Promise<void>;
  onInterrupt: () => void;
};

function postNative(command: string): boolean {
  const bridge = gameOverlayBridge();
  if (!bridge) return false;
  bridge.postMessage(command);
  return true;
}

function timeLabel(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false }).format(timestamp);
  } catch {
    return '';
  }
}

/**
 * 六三九〇批二次定稿：游戏壳只渲染直播弹幕式 HUD，不再把完整Fall聊天页缩进一个窗口。
 * 发送仍由父级 ChatWindow 的 handleSend 接管，单聊/群聊 outbox、三通道与统一记忆零分叉。
 */
export function GameDanmakuOverlay({
  messages,
  streamingContent,
  isStreaming,
  isConnected,
  inRoom,
  onSend,
  onInterrupt,
}: Props) {
  const roles = useAppStore((state) => state.roles);
  const rooms = useAppStore((state) => state.rooms);
  const currentAiId = useAppStore((state) => state.currentAiId);
  const currentRoomId = useAppStore((state) => state.currentRoomId);
  const setCurrentAiId = useAppStore((state) => state.setCurrentAiId);
  const setCurrentRoom = useAppStore((state) => state.setCurrentRoom);
  const [feedOpen, setFeedOpen] = useState(true);
  const [clickThrough, setClickThrough] = useState(false);
  const [interfaceOpacity, setInterfaceOpacity] = useState(0.94);
  const feedRef = useRef<HTMLDivElement>(null);
  const currentRole = roles.find((role) => role.id === currentAiId) || roles[0];
  const currentRoom = currentRoomId ? rooms.find((room) => room.id === currentRoomId) : undefined;
  const selectedValue = currentRoom ? `room:${currentRoom.id}` : `solo:${currentRole?.id || ''}`;
  const visible = useMemo(() => messages.slice(-18), [messages]);
  const latestVisibleContent = visible[visible.length - 1]?.content;

  useEffect(() => {
    const node = feedRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [visible.length, latestVisibleContent, isStreaming]);

  useEffect(() => {
    const bridge = gameOverlayBridge();
    if (!bridge) return;
    const onNativeMessage = (event: MessageEvent) => {
      const message = parseNativeGameOverlayMessage(event.data);
      if (message.kind === 'click-through') setClickThrough(message.enabled);
      else if (message.kind === 'opacity') setInterfaceOpacity(message.value);
    };
    bridge.addEventListener('message', onNativeMessage);
    return () => bridge.removeEventListener('message', onNativeMessage);
  }, []);

  const chooseConversation = (value: string) => {
    if (value.startsWith('room:')) {
      const roomId = value.slice('room:'.length);
      if (rooms.some((room) => room.id === roomId)) setCurrentRoom(roomId);
      return;
    }
    const roleId = value.slice('solo:'.length);
    if (roles.some((role) => role.id === roleId)) setCurrentAiId(roleId);
  };

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest('button,select,input,textarea')) return;
    postNative('drag-window');
  };

  const toggleClickThrough = () => {
    postNative('toggle-click-through');
  };

  return (
    <main
      className={`game-danmaku-shell${feedOpen ? '' : ' game-danmaku-shell--collapsed'}`}
      data-overlay-mode="danmaku"
      style={{ opacity: interfaceOpacity }}
    >
      <div className="game-danmaku-titlebar" onPointerDown={beginDrag}>
        <Grip size={15} aria-hidden="true" className="game-danmaku-drag-icon" />
        <div className="game-danmaku-conversation-picker">
          <span className={`game-danmaku-live-dot${isConnected ? ' is-online' : ''}`} aria-hidden="true" />
          <select
            aria-label="选择角色或群聊"
            value={selectedValue}
            onChange={(event) => chooseConversation(event.target.value)}
          >
            <optgroup label="角色">
              {roles.map((role) => <option key={role.id} value={`solo:${role.id}`}>角色 · {role.name}</option>)}
            </optgroup>
            <optgroup label="群聊">
              {rooms.length
                ? rooms.map((room) => <option key={room.id} value={`room:${room.id}`}>群聊 · {room.name}</option>)
                : <option disabled value="room:__empty__">还没有群聊</option>}
            </optgroup>
          </select>
          <ChevronDown size={13} aria-hidden="true" />
        </div>
        <span className="game-danmaku-memory-badge">共用原记忆</span>
        <div className="game-danmaku-window-actions">
          <button type="button" onClick={() => postNative('opacity-down')} title="再透明一点" aria-label="降低悬浮层不透明度">−</button>
          <button type="button" onClick={() => postNative('opacity-up')} title="再清楚一点" aria-label="提高悬浮层不透明度">＋</button>
          <button
            type="button"
            className={clickThrough ? 'is-active' : ''}
            onClick={toggleClickThrough}
            title="鼠标穿透游戏；按 Ctrl+Shift+L 恢复"
            aria-label="切换鼠标穿透"
          ><LockKeyhole size={13} /></button>
          <button type="button" onClick={() => setFeedOpen((value) => !value)} title={feedOpen ? '收起弹幕层' : '展开弹幕层'} aria-label={feedOpen ? '收起弹幕层' : '展开弹幕层'}>
            {feedOpen ? <PanelTopClose size={14} /> : <PanelTopOpen size={14} />}
          </button>
          <button type="button" onClick={() => { if (!postNative('close-overlay')) window.close(); }} title="关闭" aria-label="关闭"><X size={14} /></button>
        </div>
      </div>

      {clickThrough && (
        <div className="game-danmaku-clickthrough-note" role="status">鼠标已穿透 · 按 Ctrl+Shift+L 恢复操作</div>
      )}

      {feedOpen && (
        <>
          <div ref={feedRef} className="game-danmaku-feed" aria-live="polite">
            {visible.length === 0 && !isStreaming && (
              <div className="game-danmaku-empty">
                {currentRoom ? `在「${currentRoom.name}」里说点什么` : `和${currentRole?.name || '角色'}说点什么`}
              </div>
            )}
            {visible.map((message) => {
              const authorRole = message.role === 'assistant'
                ? roles.find((role) => role.id === (message.aiId || currentRole?.id))
                : undefined;
              const authorName = message.role === 'user' ? '我' : (authorRole?.name || '角色');
              const text = stripDisplayProtocols(message.content || '').trim();
              return (
                <article
                  key={message.id}
                  className={`game-danmaku-message ${message.role === 'user' ? 'is-user' : 'is-assistant'}${message.isSystem ? ' is-system' : ''}`}
                >
                  {message.role === 'assistant' ? (
                    <RoleAvatar name={authorName} color={authorRole?.color} avatar={authorRole?.avatar} size={28} />
                  ) : (
                    <span className="game-danmaku-user-avatar" aria-hidden="true">我</span>
                  )}
                  <div className="game-danmaku-message-body">
                    <div className="game-danmaku-message-meta">
                      <b style={authorRole?.color ? { color: authorRole.color } : undefined}>{authorName}</b>
                      {inRoom && message.role === 'assistant' && <span>群聊成员</span>}
                      <time>{timeLabel(message.timestamp)}</time>
                    </div>
                    {text && <div className="game-danmaku-message-text">{text}</div>}
                    {!!message.images?.length && (
                      <div className="game-danmaku-images">
                        {message.images.slice(0, 3).map((source, index) => <img key={index} src={source} alt="聊天图片" />)}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
            {streamingContent && <div className="game-danmaku-stream">{streamingContent}</div>}
          </div>
          <div className="game-danmaku-composer-wrap">
            <MessageInput
              onSend={onSend}
              onInterrupt={onInterrupt}
              isStreaming={isStreaming}
              connecting={!isConnected}
              inRoom={inRoom}
            />
          </div>
        </>
      )}
    </main>
  );
}
