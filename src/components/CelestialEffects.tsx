import { memo } from 'react';

/** A very light pearl/orbit layer; the wallpaper remains the visual lead. */
export const CelestialEffects = memo(function CelestialEffects() {
  return (
    <div className="fixed inset-0 pointer-events-none z-[1] overflow-hidden" aria-hidden="true">
      <i className="celestial-orbit celestial-orbit-a" />
      <i className="celestial-orbit celestial-orbit-b" />
      {Array.from({ length: 7 }, (_, index) => (
        <i key={index} className={`celestial-pearl celestial-pearl-${index + 1}`} />
      ))}
    </div>
  );
});
