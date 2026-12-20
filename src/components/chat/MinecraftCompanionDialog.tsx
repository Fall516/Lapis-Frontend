import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Gamepad2, ImagePlus, Trash2 } from 'lucide-react';
import { useAppStore, type Role, type RoleMinecraftCompanion } from '../../stores/appStore';
import { resetMinecraftRoleSkin, selectMinecraftRole, uploadMinecraftRoleSkin, useMinecraftEffectiveMode } from '../../utils/minecraftEffectiveMode';
import { isNameMinecraftRole, minecraftCompanionRequestPreferences, resolveMinecraftCompanion } from '../../utils/minecraftCompanionPreferences';
import { OverlayCloseButton } from '../OverlayCloseButton';
import { NumInput } from '../NumInput';

function DurationFields({ label, totalSeconds, onChange }: {
  label: string;
  totalSeconds: number;
  onChange: (seconds: number) => void;
}) {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return (
    <div className="flex items-center gap-2 text-[11px] text-brown-light/65">
      <span className="min-w-0 flex-1">{label}</span>
      <label className="flex items-center gap-1">
        <NumInput
          aria-label={`${label}分钟`}
          step={1} value={minutes}
          onNum={(v) => { onChange(Math.max(0, Math.round(v)) * 60 + seconds); }}
          className="w-16 rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 text-right font-mono text-[11px] text-brown outline-none dark:border-white/8 dark:bg-white/[0.04]"
        />
        <span>分</span>
      </label>
      <label className="flex items-center gap-1">
        <NumInput
          aria-label={`${label}秒钟`}
          step={1} value={seconds}
          onNum={(v) => { onChange(minutes * 60 + Math.max(0, Math.round(v))); }}
          className="w-14 rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 text-right font-mono text-[11px] text-brown outline-none dark:border-white/8 dark:bg-white/[0.04]"
        />
        <span>秒</span>
      </label>
    </div>
  );
}

function readSkinFile(file: File): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    if (file.type !== 'image/png') { reject(new Error('请选择 PNG 皮肤文件')); return; }
    if (file.size > 256 * 1024) { reject(new Error('皮肤文件需小于 256KB')); return; }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('皮肤文件读取失败'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const image = new Image();
      image.onerror = () => reject(new Error('这张 PNG 无法读取'));
      image.onload = () => resolve({ dataUrl, width: image.naturalWidth, height: image.naturalHeight });
      image.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function MinecraftCompanionDialog({ role, onClose, embedded = false }: {
  role: Role;
  onClose: () => void;
  embedded?: boolean;
}) {
  const updateRole = useAppStore((state) => state.updateRole);
  const minecraftMode = useMinecraftEffectiveMode(role.id);
  const [busy, setBusy] = useState(false);
  const [skinBusy, setSkinBusy] = useState(false);
  const [skinPreview, setSkinPreview] = useState('');
  const [hasCustomSkin, setHasCustomSkin] = useState(false);
  const [notice, setNotice] = useState('');
  const [draft, setDraft] = useState<RoleMinecraftCompanion>(() => resolveMinecraftCompanion(role));
  const current = draft;
  const isName = isNameMinecraftRole(role);

  const updateDraft = (patch: Partial<RoleMinecraftCompanion>) => {
    setDraft((value) => resolveMinecraftCompanion({ ...role, minecraftCompanion: value }, patch));
  };
  const confirm = async () => {
    const next = resolveMinecraftCompanion(role, draft);
    updateRole(role.id, { minecraftCompanion: next });
    setBusy(true);
    setNotice('');
    const result = await selectMinecraftRole(role.id, minecraftCompanionRequestPreferences(role, next));
    setBusy(false);
    setNotice(result.ok ? `已保存 ${role.name} 的独立设置并设为我的世界陪伴` : (result.error || '设置失败'));
  };

  useEffect(() => {
    setDraft(resolveMinecraftCompanion(role));
    setNotice('');
    // 只在切到另一个精确 role.id 时重建草稿；同角色确认保存后的 store 回写不能反过来清掉成功提示。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role.id]);

  useEffect(() => {
    let disposed = false;
    let objectUrl = '';
    void fetch(`/api/minecraft-play/role-skin/${encodeURIComponent(role.id)}?v=${Date.now()}`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) return;
        objectUrl = URL.createObjectURL(await response.blob());
        if (!disposed) {
          setSkinPreview(objectUrl);
          setHasCustomSkin(true);
        }
      }).catch(() => undefined);
    return () => {
      disposed = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [role.id]);

  const content = (
    <>
        <div className="flex items-start gap-2.5">
          <Gamepad2 size={17} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium text-brown">我的世界陪伴</div>
            <div className="mt-0.5 text-[10px] leading-relaxed text-brown-light/50">
              让Fall里的「{role.name}」进入 Minecraft。它与文字游戏卡的“游戏助手”完全独立。
            </div>
          </div>
        </div>

        <div className="mt-3 space-y-2.5 rounded-xl border border-cream-dark/15 bg-white/20 p-3 dark:border-white/6 dark:bg-white/[0.025]">
          <DurationFields
            label="C 线身体自主续作间隔"
            totalSeconds={current.bodyIntervalSeconds}
            onChange={(bodyIntervalSeconds) => { updateDraft({ bodyIntervalSeconds }); }}
          />
          <div className="text-[9px] leading-relaxed text-brown-light/42">C 线的低频本机续作检查：角色完全空闲时才会尝试接上一个采集、整理或巡游动作，不调用模型。护主、避险、拾取、个人空间和陪伴跟随是即时反射，不受这个间隔限制。分钟、秒钟都可填，可精确到秒，不设上限；0 分 0 秒会关闭这项低频续作，但不会关闭其他 C 线反射、A 线或聊天。</div>

          <div className="border-t border-cream-dark/12 pt-2.5 dark:border-white/5">
            <DurationFields
              label="角色自主判断间隔"
              totalSeconds={current.modelIntervalSeconds}
              onChange={(modelIntervalSeconds) => { updateDraft({ modelIntervalSeconds }); }}
            />
          </div>
          <div className="text-[9px] leading-relaxed text-brown-light/42">B 线中期复盘与陪伴交流间隔：模型会观察近况、保留或修订长期任务、插入紧急步骤，也会在合适时主动说话、接话或聊两句；文字与语音聊天会立即触发一次 B 线。A 线没有时间设置：进世界缺少长期任务时建立一条 30–90 分钟、至少六阶段且跨资源/行动环节的真正长期任务，整条任务完成就立刻续规划；一轮观察或巡视不会显示成 A 线计划。C 线护主、避险、拾取、个人空间与陪伴跟随均为本机即时反射，不调用模型。0 分 0 秒只关闭定时 B 线，不会关闭 A 线、聊天或 C 线。</div>

          <div className="flex items-center gap-2 border-t border-cream-dark/12 pt-2.5 text-[11px] text-brown-light/65 dark:border-white/5">
            <span className="min-w-0 flex-1">角色发言颜色</span>
            <label className="flex items-center gap-2 rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 dark:border-white/8 dark:bg-white/[0.04]">
              <input
                aria-label="角色发言颜色"
                type="color"
                value={current.chatColor}
                onChange={(event) => {
                  const chatColor = event.target.value.toUpperCase();
                  updateDraft({ chatColor });
                }}
                className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              />
              <span className="font-mono text-[10px] uppercase">{current.chatColor}</span>
            </label>
          </div>

          <div className="flex items-center gap-2 border-t border-cream-dark/12 pt-2.5 text-[11px] text-brown-light/65 dark:border-white/5">
            <span className="min-w-0 flex-1">我的发言颜色</span>
            <label className="flex items-center gap-2 rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 dark:border-white/8 dark:bg-white/[0.04]">
              <input
                aria-label="我的发言颜色"
                type="color"
                value={current.playerChatColor}
                onChange={(event) => {
                  const playerChatColor = event.target.value.toUpperCase();
                  updateDraft({ playerChatColor });
                }}
                className="h-6 w-8 cursor-pointer border-0 bg-transparent p-0"
              />
              <span className="font-mono text-[10px] uppercase">{current.playerChatColor}</span>
            </label>
          </div>

          <div className="flex items-center gap-2 border-t border-cream-dark/12 pt-2.5 text-[11px] text-brown-light/65 dark:border-white/5">
            <span className="min-w-0 flex-1">角色身体模型</span>
            {isName ? (
              <span className="rounded-lg bg-accent/10 px-2 py-1.5 text-accent">宽肩 Classic（男性）</span>
            ) : (
              <select
                value={current.skinModel}
                onChange={(event) => {
                  const skinModel = event.target.value === 'slim' ? 'slim' : 'wide';
                  updateDraft({ skinModel });
                }}
                className="rounded-lg border border-cream-dark/20 bg-white/40 px-2 py-1.5 text-[11px] text-brown outline-none dark:border-white/8 dark:bg-white/[0.04]"
              >
                <option value="wide">宽肩 Classic</option>
                <option value="slim">窄肩 Slim</option>
              </select>
            )}
          </div>

          <div className="border-t border-cream-dark/12 pt-2.5 dark:border-white/5">
            <div className="flex items-center gap-3">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-cream-dark/20 bg-black/5 [image-rendering:pixelated] dark:border-white/8 dark:bg-white/[0.04]">
                {skinPreview
                  ? <img src={skinPreview} alt={`${role.name}的 Minecraft 皮肤`} className="h-full w-full object-cover [image-rendering:pixelated]" />
                  : <ImagePlus size={20} className="text-brown-light/35" />}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-brown-light/65">{role.name}的独立皮肤</div>
                <div className="mt-0.5 text-[9px] leading-relaxed text-brown-light/42">PNG，64×64；切换陪玩角色时自动换成该角色自己的皮肤。</div>
                <div className="mt-2 flex gap-2">
                  <label className="cursor-pointer rounded-lg bg-accent/10 px-2.5 py-1.5 text-[10px] text-accent">
                    {skinBusy ? '处理中…' : hasCustomSkin ? '更换皮肤' : '上传皮肤'}
                    <input
                      type="file" accept="image/png" className="hidden" disabled={skinBusy}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.currentTarget.value = '';
                        if (!file) return;
                        setSkinBusy(true);
                        setNotice('');
                        void readSkinFile(file).then(async ({ dataUrl, width, height }) => {
                          if (width !== 64 || (height !== 64 && height !== 32)) throw new Error('Minecraft 皮肤尺寸必须是 64×64（也兼容旧版 64×32）');
                          const result = await uploadMinecraftRoleSkin(role.id, dataUrl);
                          if (!result.ok) throw new Error(result.error || '角色皮肤保存失败');
                          setSkinPreview(dataUrl);
                          setHasCustomSkin(true);
                          setNotice(`已保存 ${role.name} 的独立皮肤，游戏内会自动热切换`);
                        }).catch((error) => setNotice(error instanceof Error ? error.message : '角色皮肤保存失败'))
                          .finally(() => setSkinBusy(false));
                      }}
                    />
                  </label>
                  {hasCustomSkin && (
                    <button
                      type="button" disabled={skinBusy}
                      onClick={() => {
                        setSkinBusy(true);
                        setNotice('');
                        void resetMinecraftRoleSkin(role.id).then((result) => {
                          if (!result.ok) throw new Error(result.error || '恢复默认皮肤失败');
                          setSkinPreview('');
                          setHasCustomSkin(false);
                          setNotice(`已让 ${role.name} 恢复默认角色皮肤`);
                        }).catch((error) => setNotice(error instanceof Error ? error.message : '恢复默认皮肤失败'))
                          .finally(() => setSkinBusy(false));
                      }}
                      className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-[10px] text-brown-light/55 disabled:opacity-50"
                    >
                      <Trash2 size={11} />恢复默认
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-3 text-[9px] leading-relaxed text-brown-light/45">
          上面的间隔、颜色和身体模型只是「{role.name}」的草稿；关闭或取消不会保存，也不会切换陪伴角色。皮肤上传按角色 ID 独立保存，不会覆盖其他角色。
        </div>
        {notice && <div className="mt-2.5 text-center text-[10px] text-accent/85">{notice}</div>}
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="flex-1 rounded-xl bg-cream-dark/35 px-3 py-2.5 text-[12px] text-brown disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => { void confirm(); }}
            className="flex-[1.4] rounded-xl bg-accent px-3 py-2.5 text-[12px] text-white disabled:opacity-50"
          >
            {busy ? '正在连接…' : minecraftMode.selectedAiId === role.id ? '确定并保存本角色设置' : '确定并设为我的世界陪伴'}
          </button>
        </div>
    </>
  );

  if (embedded) return content;
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[72] flex items-center justify-center p-3 pgy-overlay" onClick={onClose}>
      <div className="relative max-h-[90vh] w-[min(94vw,390px)] overflow-y-auto rounded-2xl border modal-line modal-sheet p-4 pt-12 shadow-xl" onClick={(event) => event.stopPropagation()} role="dialog" aria-modal="true" aria-label={`${role.name}的游戏陪伴设置`}>
        <OverlayCloseButton onClose={onClose} className="right-3 top-2" label="关闭游戏陪伴设置" />
        {content}
      </div>
    </div>,
    document.body,
  );
}
