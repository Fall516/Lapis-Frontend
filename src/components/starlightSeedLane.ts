import * as THREE from 'three';

/** One camera-facing ellipse shared by arriving, resting and departing seeds. */
export function seedLanePoint(angle: number, width: number, height: number, target = new THREE.Vector3()) {
  return target.set(Math.cos(angle) * width, Math.sin(angle) * height, 0);
}

/** Resting places occupy the upper and lower arcs, leaving the crown clear. */
export function seedRestAngle(slot: number, count: number) {
  const upperCount = Math.ceil(count / 2);
  const upper = slot < upperCount;
  const rowCount = upper ? upperCount : count - upperCount;
  const index = upper ? slot : slot - upperCount;
  return (upper ? Math.PI / 2 : Math.PI * 1.5) + (index - (rowCount - 1) / 2) * .34;
}

export function seedHover(time: number, phase: number, amplitude: number) {
  return amplitude * (.8 * Math.sin(time * .82 + phase) + .2 * Math.sin(time * 1.31 + phase * .7));
}
