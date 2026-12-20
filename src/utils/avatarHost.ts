// 角色头像「公网托管」——把本地上传的头像(base64)同时传一份到 Supabase Storage 公开桶，
// 拿到公网 URL。用途：Bark 手机推送的图标只认公网图片地址(base64 用不了)，有了这个 URL，
// 推送通知里就能显示角色真实的脸。App 内显示仍用本地 base64(快、离线也行)，这个 URL 只作旁路。
import { supabase } from './supabase';

const BUCKET = 'avatars';

function safeAvatarOwner(aiId: string): string {
  return String(aiId || 'role').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 80) || 'role';
}

// base64 dataURL → Blob（浏览器原生，不依赖 fetch dataURL 的兼容性）
function dataUrlToBlob(dataUrl: string): { blob: Blob; ext: string } | null {
  const m = /^data:(image\/[a-zA-Z+]+);base64,(.+)$/.exec(dataUrl);
  if (!m) return null;
  const mime = m[1];
  const ext = mime.split('/')[1].replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  try {
    const bin = atob(m[2]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return { blob: new Blob([arr], { type: mime }), ext };
  } catch {
    return null;
  }
}

/**
 * 把某角色的头像 dataURL 传到公开桶，返回公网 URL。
 * 失败(桶不存在/无权限/网络)返回 null——调用方降级即可，绝不阻塞头像本地保存。
 * 每次发布使用全新的对象路径。Bark 的图标缓存有时会忽略 URL 查询参数，因此不能继续
 * 覆盖 `${aiId}.${ext}` 后只追加 `?v=`；路径本身不变会让新推送仍显示旧头像。
 */
export async function uploadAvatarPublic(aiId: string, dataUrl: string): Promise<string | null> {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) {
    // 已经是 http 链接就直接用，不用再传
    return /^https?:\/\//.test(dataUrl) ? dataUrl : null;
  }
  const parsed = dataUrlToBlob(dataUrl);
  if (!parsed) return null;
  // 首选Fall自己的云端头像托管。它与 Bark 投递服务器同生命周期，不依赖 Supabase 头像桶
  // 的公开策略；换头像时上传一次，之后关掉前端仍能一直使用这条不可变 URL。
  try {
    const response = await fetch('/api/role-avatar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ aiId, dataUrl }),
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok && /^https?:\/\//.test(result?.iconUrl || '')) return result.iconUrl;
  } catch { /* 旧服务器/瞬时网络异常时继续走 Supabase 兼容兜底 */ }
  const revision = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `${safeAvatarOwner(aiId)}/${revision}.${parsed.ext}`;
  try {
    const { error } = await supabase.storage.from(BUCKET).upload(path, parsed.blob, {
      upsert: false,
      contentType: parsed.blob.type,
      // 文件名不可变，因此可以长缓存；下一次换头像一定是另一条 URL。
      cacheControl: '31536000',
    });
    if (error) return null;
    const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
    return data?.publicUrl || null;
  } catch {
    return null;
  }
}

/** 旧版固定对象路径会被 Bark 缓存；本地仍有 dataURL 时，启动后自动重发到不可变新路径。 */
export function publicAvatarNeedsImmutablePath(aiId: string, avatarUrl?: string): boolean {
  if (!avatarUrl || !/^https?:\/\//.test(avatarUrl)) return true;
  try {
    const marker = `/storage/v1/object/public/${BUCKET}/`;
    const pathname = decodeURIComponent(new URL(avatarUrl).pathname);
    const at = pathname.indexOf(marker);
    if (at < 0) return false; // 用户自己填写的外部 URL 不迁移。
    const objectPath = pathname.slice(at + marker.length);
    // 一〇一六批：数据库迁回自家服务器后 Supabase 头像桶会一并停用，所以这个角色在桶里的任何
    // 对象（旧固定路径或新式 owner/revision 路径）都要趁本地还有原图时重发到 /api/role-avatar。
    const owner = safeAvatarOwner(aiId).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${owner}(?:\\.[A-Za-z0-9+_-]+|/[A-Za-z0-9._+-]+)$`).test(objectPath);
  } catch {
    return false;
  }
}
