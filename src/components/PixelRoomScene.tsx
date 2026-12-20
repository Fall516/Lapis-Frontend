import type { GachaPrize } from '../stores/arcadeStore';
import {
  CABINET_SLOTS, ROOM_H, ROOM_HOTSPOTS, ROOM_W, hotspotStyle, slotStyle,
  type RoomSpotId,
} from '../utils/pixelRoom';
import { GachaPrizeFace } from './GachaPrizeFace';

export function PixelRoomScene({
  night,
  selected,
  onSelect,
  cabinetPrizes,
}: {
  night: boolean;
  selected: RoomSpotId | null;
  onSelect: (id: RoomSpotId) => void;
  cabinetPrizes: GachaPrize[];
}) {
  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-cream-dark/15 dark:border-white/10 bg-[#1a1520]" style={{ aspectRatio: `${ROOM_W} / ${ROOM_H}` }}>
      <img src={night ? '/room-art/room-night.webp' : '/room-art/room-day.webp'} alt="精致像素房间" className="absolute inset-0 h-full w-full object-cover" />
      {cabinetPrizes.slice(0, CABINET_SLOTS.length).map((prize, i) => (
        <div key={prize.id} className="absolute pointer-events-none flex items-center justify-center" style={slotStyle(CABINET_SLOTS[i])}>
          <GachaPrizeFace prize={prize} size={34} />
        </div>
      ))}
      {ROOM_HOTSPOTS.map((hs) => (
        <button
          key={hs.id}
          type="button"
          data-spot={hs.id}
          aria-label={`${hs.label} · ${hs.hint}`}
          aria-pressed={selected === hs.id}
          onClick={() => onSelect(hs.id)}
          className={`absolute rounded-sm transition ${selected === hs.id ? 'ring-2 ring-amber-200/90 bg-white/10' : 'bg-transparent hover:bg-white/10'}`}
          style={hotspotStyle(hs)}
        />
      ))}
    </div>
  );
}
