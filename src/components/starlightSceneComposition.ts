import * as THREE from 'three';

/** Crown spin and the orbit plane are independent. Manual dragging still tilts both. */
export function createHeroRingMotion(parent: THREE.Object3D, ring: THREE.Object3D) {
  const pose = new THREE.Euler(1.08, -.05, -.22, 'ZYX');
  const orientation = new THREE.Quaternion();
  return (time: number, dragX = 0, dragY = 0) => {
    pose.set(1.08 + Math.sin(time * .09) * .035 + dragX,
      -.05 + Math.sin(time * .07) * .025 + dragY,
      -.22 + Math.sin(time * .055) * .045, 'ZYX');
    orientation.setFromEuler(pose);
    ring.quaternion.copy(parent.quaternion).invert().multiply(orientation);
  };
}

/** Fill a useful part of the short edge, while making the approach visibly larger. */
export function planetFocusScale(crownRadius: number, halfShortEdge: number,
  overviewScale: number, overviewDepth: number, focusDistance: number) {
  const radius = Math.max(.1, crownRadius);
  const compositionScale = halfShortEdge * .74 / radius;
  const approachScale = overviewScale * 2.5 * focusDistance / Math.max(.1, overviewDepth);
  return Math.min(halfShortEdge * .84 / radius, Math.max(compositionScale, approachScale));
}
