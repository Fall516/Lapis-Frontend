import * as THREE from 'three';

/** Keep the exact rendered seed, with independent fading materials and shared geometry. */
export function captureDepartingSeed(source: THREE.Group, parent: THREE.Object3D) {
  source.updateWorldMatrix(true, true);
  parent.updateWorldMatrix(true, false);
  const group = source.clone(true);
  const materials: Array<{ material: THREE.Material; opacity: number }> = [];
  group.traverse((node) => {
    const object = node as THREE.Mesh;
    if (!object.material) return;
    const copy = (material: THREE.Material) => {
      const cloned = material.clone();
      materials.push({ material: cloned, opacity: material.opacity });
      return cloned;
    };
    object.material = Array.isArray(object.material) ? object.material.map(copy) : copy(object.material);
  });
  new THREE.Matrix4().copy(parent.matrixWorld).invert().multiply(source.matrixWorld)
    .decompose(group.position, group.quaternion, group.scale);
  group.visible = true;
  parent.add(group);
  return {
    group, materials, origin: group.position.clone(), rotation: group.quaternion.clone(), scale: group.scale.clone(),
    dispose() {
      group.removeFromParent();
      materials.forEach(({ material }) => material.dispose());
    },
  };
}

/** Travel is visible before fading; a new round never resets the outgoing round. */
export function seedDepartureFrame(ageSeconds: number, duration = 5.2) {
  const progress = THREE.MathUtils.clamp(ageSeconds / duration, 0, 1);
  const fade = THREE.MathUtils.smoothstep(progress, .6, 1);
  return { progress, travel: progress * (.35 + .65 * progress), opacity: 1 - fade, done: progress >= 1 };
}

/** A seed first joins one shared outward curling lane, then follows the wind
 * offscreen. The lane is mostly common to the batch, so outgoing and incoming
 * seeds read as a quiet queue instead of unrelated straight-line flights. */
export function seedDeparturePosition(origin: THREE.Vector3, center: THREE.Vector3, progress: number, radius = 1.35) {
  const start = origin.clone().sub(center);
  // Every departing seed follows the same visible queue lane as incoming
  // seeds: a shared oval procession with a small phase offset from origin.
  const laneAngle = Math.PI * .52;
  const angle = laneAngle + progress * Math.PI * 1.24;
  const spread = .78 + progress * .62;
  const spiral = new THREE.Vector3(
    Math.cos(angle) * radius * spread,
    Math.sin(angle) * radius * .76 * spread,
    start.z + Math.sin(progress * Math.PI * 2) * .16 - progress * .3,
  );
  const join = THREE.MathUtils.smoothstep(progress, 0, .23);
  const wind = THREE.MathUtils.smoothstep(progress, .62, 1);
  const windDistance = wind * (1.05 + radius * .34);
  const windLane = new THREE.Vector3(Math.cos(laneAngle), Math.sin(laneAngle) * .76, 0).multiplyScalar(windDistance);
  return start.lerp(spiral, join).add(center).add(windLane);
}
