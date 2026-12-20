import { useEffect, useState } from 'react';
import type { GachaPrize } from '../stores/arcadeStore';
import { DEFAULT_PRIZE_BY_ID } from '../utils/gachaPool';
import { idbGet } from '../utils/idbStore';
import { PixelPrizeArt } from './PixelPrizeArt';

const FIXED_PRIZE_IMAGES: Record<string, string> = {
  'paper-crane': '/room-art/prizes/paper-crane.webp',
  'sea-shell': '/room-art/prizes/sea-shell.webp',
  'orange-candy': '/room-art/prizes/orange-candy.webp',
  'starlight-jar': '/room-art/prizes/starlight-jar.webp',
  'tiny-mushroom': '/room-art/prizes/tiny-mushroom.webp',
  'old-stamp': '/room-art/prizes/old-stamp.webp',
  'round-button': '/room-art/prizes/round-button.webp',
  'paper-boat': '/room-art/prizes/paper-boat.webp',
  'star-lamp': '/room-art/prizes/star-lamp.webp',
  kaleido: '/room-art/prizes/kaleido.webp',
  'music-box': '/room-art/prizes/music-box.webp',
  'cat-bell': '/room-art/prizes/cat-bell.webp',
  'aurora-jar': '/room-art/prizes/aurora-jar.webp',
  'pocket-watch': '/room-art/prizes/pocket-watch.webp',
  'tiny-planet': '/room-art/prizes/tiny-planet.webp',
};

function CustomImg({ imgKey, size = 40 }: { imgKey: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    void idbGet<string>(imgKey).then((v) => { if (on) setSrc(v || null); });
    return () => { on = false; };
  }, [imgKey]);
  if (!src) return null;
  return <img src={src} width={size} height={size} className="rounded" style={{ imageRendering: 'pixelated' }} alt="" />;
}

function FixedPrizeImg({ prizeId, size }: { prizeId: string; size: number }) {
  const [failed, setFailed] = useState(false);
  const art = DEFAULT_PRIZE_BY_ID[prizeId]?.art;
  const src = FIXED_PRIZE_IMAGES[prizeId];
  if (failed || !src) return art ? <PixelPrizeArt art={art} size={size} /> : null;
  return <img src={src} width={size} height={size}
    onError={() => setFailed(true)} className="object-contain drop-shadow-sm" alt={DEFAULT_PRIZE_BY_ID[prizeId]?.name || '收藏品'} />;
}

// 抽奖藏品门面（精制固定图 / IDB 图 / emoji 三级回落），商店与房间收藏柜共用。
export function GachaPrizeFace({ prize, size = 40 }: { prize: GachaPrize; size?: number }) {
  if (prize.img?.startsWith('px:')) {
    return <FixedPrizeImg prizeId={prize.img.slice(3)} size={size} />;
  }
  if (prize.img?.startsWith('idb:')) return <CustomImg imgKey={prize.img.slice(4)} size={size} />;
  return <div style={{ fontSize: size * 0.6, lineHeight: 1 }}>{prize.emoji || '🎁'}</div>;
}
