import { Users } from 'lucide-react';

/** 统一渲染一个头像：有图片用图片，否则用颜色圆形 + 名字首字（群聊用群图标）。 */
export function RoleAvatar({ name, color, avatar, size = 40, group = false, className = '' }: {
  name?: string;
  color?: string;
  avatar?: string;
  size?: number;
  group?: boolean;
  className?: string;
}) {
  if (avatar) {
    return (
      <img
        src={avatar}
        alt=""
        className={`rounded-full object-cover shrink-0 ${className}`}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <div
      className={`rounded-full flex items-center justify-center shrink-0 text-white font-medium overflow-hidden ${className}`}
      style={{ width: size, height: size, background: color || '#bf8568', fontSize: Math.round(size * 0.4) }}
    >
      {group ? <Users size={Math.round(size * 0.45)} /> : (name?.slice(0, 1) || '·')}
    </div>
  );
}
