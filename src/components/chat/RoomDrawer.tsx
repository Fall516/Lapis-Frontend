import { useRef, useState } from 'react';
import { Image as ImageIcon, Eraser, Trash2, Upload, Download, Settings2, Gamepad2, WandSparkles } from 'lucide-react';
import { openTarot } from '../../utils/tarotEntry.ts';
import { useAppStore, type Room } from '../../stores/appStore';
import { useChatStore } from '../../stores/chatStore';
import { readImageScaled } from '../../utils/image';
import { OverlayCloseButton } from '../OverlayCloseButton';
import { DrawerSection } from './DrawerSection';
import { Expl } from '../Expl';
import { ToggleSwitch } from '../ToggleSwitch';
import { RoomThemeCard } from './RoomThemeCard';

// 群聊右侧抽屉内容：成员各自资料、群游戏助手、群统一主题/背景/游戏外观、聊天管理。
export function RoomDrawer({ room, onClose }: { room: Room; onClose: () => void }) {
  const updateRoom = useAppStore((s) => s.updateRoom);
  const deleteRoom = useAppStore((s) => s.deleteRoom);
  const hideChatDisplay = useAppStore((s) => s.hideChatDisplay);
  const setPage = useAppStore((s) => s.setPage);
  const setCurrentRoom = useAppStore((s) => s.setCurrentRoom);
  const roles = useAppStore((s) => s.roles);
  const globalChatFontSize = useAppStore((s) => s.chatFontSize);
  const isDark = useAppStore((s) => s.darkMode) === 'dark';
  const clearRoomChat = useChatStore((s) => s.clearRoomChat);
  const members = room.memberIds.map((id) => roles.find((role) => role.id === id)).filter(Boolean);
  const gameCardOpacity = Math.max(0, Math.min(1, room.gameCardOpacity ?? 0.42));
  const gameCardFontSize = Math.max(12, Math.min(30, room.gameCardFontSize ?? globalChatFontSize));
  const gameCardContentWidth = Math.max(60, Math.min(100, room.gameCardContentWidth ?? 100));
  const defaultTextColor = isDark ? '#edf1f7' : '#344054';
  const defaultActionColor = room.gameCardTextColor || defaultTextColor;

  const bgRef = useRef<HTMLInputElement>(null);
  const [delConfirm, setDelConfirm] = useState(false);

  const onBg = async (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; if (f) updateRoom(room.id, { chatBackground: await readImageScaled(f, 1600, 2880) }); e.target.value = ''; }; // 五四一批：短图仍可用，纵向长图保留原比例与更高上限

  const buttons = [
    { key: 'hide', icon: <Eraser size={16} />, label: '清空', danger: false, onClick: () => hideChatDisplay(room.id) },
    { key: 'del', icon: <Trash2 size={16} />, label: '删除', danger: true, onClick: () => { onClose(); setDelConfirm(true); } },
    { key: 'exp', icon: <Upload size={16} />, label: '导出', danger: false, onClick: () => { onClose(); setPage('backup'); } },
    { key: 'imp', icon: <Download size={16} />, label: '导入', danger: false, onClick: () => { onClose(); setPage('backup'); } },
    // 一一〇六批：群聊里抽塔罗——抽牌零模型，牌面作为一条可见消息发进本群，成员按群聊既有规则回应。
    { key: 'tarot', icon: <WandSparkles size={16} />, label: '塔罗', danger: false, onClick: () => { onClose(); openTarot({ roomId: room.id }); } },
  ];

  return (
    <>
      {/* 六四一批：与单聊右栏同款分组小标题，一眼分清每块归属；卡片功能不动。 */}
      <DrawerSection title="成员" />
      <button onClick={() => { onClose(); setPage('group-rooms'); }} className="w-full px-3 py-2.5 rounded-xl bg-accent/10 text-accent text-left flex items-center justify-between active:scale-[0.98] transition">
        <span className="flex items-center gap-2"><Settings2 size={14} /> 群成员 / 详细设置</span><span>→</span>
      </button>

      <div className="mt-2 page-card p-3 space-y-2" style={{ borderRadius: '0.9rem' }}>
        <div className="text-[10px] text-brown-light/50">本群发送时逐个读取成员自己的配置</div>
        {members.map((member) => member && (
          <div key={member.id} className="flex items-center justify-between gap-2 text-[10px]">
            <span className="min-w-0 truncate text-brown">{member.name}</span>
            <span className="shrink-0 text-brown-light/42">
              {member.presetId ? '预设' : '无预设'} · {member.worldbookIds?.length || 0} 本世界书 · {member.regexIds?.length || 0} 个正则
            </span>
          </div>
        ))}
        <Expl text="群聊不再使用统一预设、世界书或正则。每个角色只带自己的绑定；去角色单聊右栏可分别修改。" />
      </div>

      <DrawerSection title="游戏助手" />
      <div data-room-game-assistant-card className="page-card p-3 space-y-2" style={{ borderRadius: '0.9rem' }}>
        <div className="flex items-center gap-2.5">
          <Gamepad2 size={15} className="text-accent shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-[12.5px] text-brown">群聊游戏助手</div>
            <div className="text-[9.5px] text-brown-light/45">{room.gameAssistantEnabled ? '本群已开启' : '本群已关闭'}</div>
          </div>
          <ToggleSwitch
            checked={!!room.gameAssistantEnabled}
            onCheckedChange={() => {
              updateRoom(room.id, { gameAssistantEnabled: !room.gameAssistantEnabled });
              // 群活动切换不改变各成员的稳定身份层，保留其原有记忆快照。
            }}
            label={room.gameAssistantEnabled ? '关闭群聊游戏助手' : '开启群聊游戏助手'}
          />
        </div>
        <Expl text="开启后群内所有角色进入游戏助手链路，但仍分别使用各自角色卡、变量、脚本、预设、世界书和正则；不会合并成一份群配置。" />
        {room.gameAssistantEnabled && (
          <div data-room-game-appearance className="mt-3 space-y-3 border-t border-cream-dark/12 pt-3 dark:border-white/5">
            <div className="text-[11.5px] text-brown">群聊游戏外观</div>
            <div>
              <div className="flex items-center justify-between text-[9.5px] text-brown-light/58"><span>背景透明度</span><span className="font-mono text-accent">{Math.round(gameCardOpacity * 100)}%</span></div>
              <input type="range" min={0} max={1} step={0.01} value={gameCardOpacity} onChange={(event) => updateRoom(room.id, { gameCardOpacity: Number(event.target.value) })} className="mt-1 w-full accent-accent" aria-label="群聊游戏背景透明度" />
            </div>
            <div className="border-t border-cream-dark/12 pt-2 dark:border-white/5">
              <div className="flex items-center justify-between text-[9.5px] text-brown-light/58"><span>正文字号</span><span className="font-mono text-accent">{gameCardFontSize}px</span></div>
              <input type="range" min={12} max={30} step={1} value={gameCardFontSize} onChange={(event) => updateRoom(room.id, { gameCardFontSize: Number(event.target.value) })} className="mt-1 w-full accent-accent" aria-label="群聊游戏正文字号" />
              <button type="button" onClick={() => updateRoom(room.id, { gameCardFontSize: undefined })} className="mt-1 text-[8.5px] text-accent/70">跟随全局 {globalChatFontSize}px</button>
            </div>
            <div className="border-t border-cream-dark/12 pt-2 dark:border-white/5">
              <div className="flex items-center justify-between text-[9.5px] text-brown-light/58"><span>剧情正文宽度</span><span className="font-mono text-accent">{gameCardContentWidth}%</span></div>
              <input type="range" min={60} max={100} step={1} value={gameCardContentWidth} onChange={(event) => updateRoom(room.id, { gameCardContentWidth: Number(event.target.value) })} className="mt-1 w-full accent-accent" aria-label="群聊游戏剧情正文宽度" />
            </div>
            {([
              ['gameCardTextColor', '正文颜色', room.gameCardTextColor || defaultTextColor, defaultTextColor],
              ['gameCardActionColor', '动作描写颜色（默认跟正文）', room.gameCardActionColor || defaultActionColor, defaultActionColor],
              ['gameCardQuoteColor', '双引号台词颜色（默认跟重点色）', room.gameCardQuoteColor || '#9a6f78', '#9a6f78'],
            ] as const).map(([key, label, value, fallback]) => (
              <div key={key} className="flex items-center gap-2 border-t border-cream-dark/12 pt-2 dark:border-white/5">
                <span className="min-w-0 flex-1 text-[9.5px] text-brown-light/58">{label}</span>
                {room[key] && <button type="button" onClick={() => updateRoom(room.id, { [key]: undefined })} className="text-[8.5px] text-accent/70">恢复默认</button>}
                <input type="color" value={value || fallback} onChange={(event) => updateRoom(room.id, { [key]: event.target.value })} className="h-7 w-9 rounded border-0 bg-transparent p-0" aria-label={`群聊游戏${label}`} />
              </div>
            ))}
            <Expl text="这里只统一群聊的显示；角色自己的单聊游戏外观仍按各自设置。" />
          </div>
        )}
      </div>

      <DrawerSection title="外观" />
      <RoomThemeCard room={room} />
      {/* 群背景 */}
      <div className="mt-2 page-card px-3 py-2 flex items-center gap-2" style={{ borderRadius: '0.9rem' }}>
        <button onClick={() => bgRef.current?.click()} className="w-8 h-8 rounded-md overflow-hidden bg-cream-dark/15 dark:bg-[#1c1a17] flex items-center justify-center shrink-0 active:scale-95 transition">
          {room.chatBackground ? <img src={room.chatBackground} alt="" className="w-full h-full object-cover" /> : <ImageIcon size={13} className="text-brown-light/35" />}
        </button>
        <span className="flex-1 text-[10px] text-brown-light/45 truncate">{room.chatBackground ? '群聊背景已设' : '群聊背景（点图上传）'}</span>
        {room.chatBackground && <button onClick={() => updateRoom(room.id, { chatBackground: '' })} className="text-[10px] text-rose-warm/70 shrink-0">清除</button>}
        <input ref={bgRef} type="file" accept="image/*" onChange={onBg} className="hidden" />
      </div>

      <DrawerSection title="聊天管理" />
      <div className="flex items-center justify-around pt-1">
        {buttons.map((b) => (
          <button key={b.key} onClick={b.onClick} className="flex flex-col items-center gap-1.5 active:scale-90 transition">
            <span className={`w-11 h-11 rounded-full flex items-center justify-center ${b.danger ? 'bg-rose-warm/12 text-rose-warm/80' : 'bg-cream-dark/20 dark:bg-[#1c1a17] text-brown-light/55'}`}>{b.icon}</span>
            <span className="text-[10px] text-brown-light/50">{b.label}</span>
          </button>
        ))}
      </div>

      {delConfirm && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center pgy-overlay" onClick={() => setDelConfirm(false)}>
          <div className="absolute inset-0" />
          <div className="relative w-full max-w-xs m-5 modal-sheet backdrop-blur-xl rounded-2xl p-5 space-y-3 text-center border modal-line" onClick={(e) => e.stopPropagation()}>
            <OverlayCloseButton onClose={() => setDelConfirm(false)} label="关闭删除群聊确认" />
            <div className="text-[13px] text-brown font-medium">删除群聊「{room.name}」？</div>
            <div className="text-[11px] text-brown-light/50">群聊及其聊天记录会移除（角色本身不删），不可恢复</div>
            <div className="flex gap-2">
              <button onClick={() => setDelConfirm(false)} className="flex-1 py-2 rounded-xl bg-cream-dark/30 text-brown text-[13px]">取消</button>
              <button onClick={async () => { try { await deleteRoom(room.id); clearRoomChat(room.id); setCurrentRoom(null); setDelConfirm(false); } catch { /* preserve the room and its chat until durable cancellation */ } }} className="flex-1 py-2 rounded-xl bg-rose-warm text-white text-[13px]">删除</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
