import * as THREE from 'three';

const TAU = Math.PI * 2;

export interface GlobePalette {
  core: number;
  shaft: number;
  fiber: number;
  barb: number;
  fluff: number;
  halo: number;
  achene: number;
  beak: number;
}

export interface FlyingGlobeSeed {
  group: THREE.Group;
  phase: number;
  speed: number;
  lane: number;
  base: THREE.Vector3;
}

export type FluffyCrownDensity = 'core' | 'planet' | 'moon';

export interface FluffyCrownOptions {
  density?: FluffyCrownDensity;
  seedSalt?: number;
  surfaceTexture?: THREE.Texture;
  surfaceColor?: number;
  radiusScale?: number;
  fiberLength?: number;
  densityScale?: number;
  gapPhase?: number;
  gapStrength?: number;
  pappusTexture?: THREE.Texture;
  shape?: readonly [number, number, number];
  isDark?: boolean;
}

export interface MemoryOrbitPlanetStyle {
  role?: 'hero' | 'planet';
  variant?: number;
  isDark?: boolean;
  detail?: boolean;
  pappusTextures?: THREE.Texture[];
}

function hash(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

function direction(index: number, salt = 0): THREE.Vector3 {
  const y = 1 - hash(index, 100 + salt) * 2;
  const angle = hash(index, 200 + salt) * TAU;
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

function seedHeadDirection(index: number, count: number, salt = 0): THREE.Vector3 {
  const y = 1 - ((index + .5) / Math.max(1, count)) * 2;
  const angle = index * 2.399963229728653 + salt * .017;
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  return new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
}

function lineMaterial(color: number, opacity: number): THREE.LineBasicMaterial {
  return new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: THREE.NormalBlending });
}

/**
 * 把成对的线段变成共享几何的细三棱绒管。它仍只有一个 draw call，
 * 但近看有真实侧面和明暗，不会退化成屏幕上永远 1px 的“地球仪线”。
 */
function volumeFibers(positions: number[], color: number, opacity: number, radius: number, name: string): THREE.InstancedMesh {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 5, 1, true);
  const material = new THREE.MeshLambertMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
  });
  const count = Math.floor(positions.length / 6);
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const midpoint = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let index = 0; index < count; index += 1) {
    const offset = index * 6;
    from.set(positions[offset], positions[offset + 1], positions[offset + 2]);
    to.set(positions[offset + 3], positions[offset + 4], positions[offset + 5]);
    direction.subVectors(to, from);
    const length = Math.max(.0001, direction.length());
    midpoint.copy(from).add(to).multiplyScalar(.5);
    quaternion.setFromUnitVectors(yAxis, direction.normalize());
    scale.set(radius, length, radius);
    matrix.compose(midpoint, quaternion, scale);
    mesh.setMatrixAt(index, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.name = name;
  return mesh;
}

type HeroPappusShellOptions = {
  count: number;
  radiusScale: number;
  seedSalt: number;
  shape: readonly [number, number, number];
  texture: THREE.Texture;
  isDark: boolean;
  compact: boolean;
  variant: number;
  stemPositions: number[];
  achenePositions: number[];
};

/**
 * 每个绒簇由互相垂直的两张局部伞冠切片组成，并贴合球面法线。
 * 它不是朝向镜头的 Sprite：球体旋转时会侧缩、交叠并被深度球遮住背面，因此保留真实 3D 体积。
 */
export function createCrossPappusShell({
  count,
  radiusScale,
  seedSalt,
  shape,
  texture,
  isDark,
  compact,
  variant,
  stemPositions,
  achenePositions,
}: HeroPappusShellOptions): THREE.InstancedMesh {
  const positions: number[] = [];
  const uvs: number[] = [];
  const addPlane = (angle: number, zOffset: number) => {
    const corners = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]] as const;
    const transformed = corners.map(([x, y]) => {
      const z = -x * Math.sin(angle) + zOffset;
      return [x * Math.cos(angle), y, z] as const;
    });
    [0, 1, 2, 0, 2, 3].forEach((corner) => positions.push(...transformed[corner]));
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  };
  addPlane(-.7, -.025);
  addPlane(.7, .025);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  const material = new THREE.MeshBasicMaterial({
    color: isDark ? 0xf6f8ff : 0xfffdf7,
    map: texture,
    transparent: true,
    opacity: isDark ? .24 : .2,
    alphaTest: .018,
    alphaToCoverage: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  const zAxis = new THREE.Vector3(0, 0, 1);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const spin = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const position = new THREE.Vector3();
  const normal = new THREE.Vector3();
  for (let index = 0; index < count; index += 1) {
    normal.copy(direction(index + seedSalt, 2191 + seedSalt));
    const lowFrequency = (
      Math.sin(normal.x * 4.1 + seedSalt * .021)
      + Math.cos(normal.y * 3.7 - seedSalt * .017)
      + Math.sin(normal.z * 4.6 + seedSalt * .013)
    ) / 3;
    const shellRadius = (
      .52
      + Math.pow(hash(index + seedSalt, 2081), .72) * .23
      + lowFrequency * .018
      + (hash(index + seedSalt, 2083) - .5) * .01
    ) * radiusScale;
    position.set(normal.x * shape[0], normal.y * shape[1], normal.z * shape[2]).multiplyScalar(shellRadius);
    if (hash(index + seedSalt, 2099) < .08) {
      const base = normal.clone().multiplyScalar((.08 + hash(index + seedSalt, 2101) * .06) * radiusScale);
      const end = position.clone().addScaledVector(normal, -.012 * radiusScale);
      stemPositions.push(base.x, base.y, base.z, end.x, end.y, end.z);
      achenePositions.push(base.x, base.y, base.z);
    }
    quaternion.setFromUnitVectors(zAxis, normal);
    spin.setFromAxisAngle(zAxis, hash(index + seedSalt, 2129) * TAU);
    quaternion.multiply(spin);
    const size = ((compact ? .048 : .044) + hash(index + seedSalt, 2141) * (compact ? .034 : .036)) * radiusScale;
    scale.set(size * (.82 + hash(index + seedSalt, 2153) * .36), size, size);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(index, matrix);
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.frustumCulled = false;
  mesh.name = `memory-planet-hero-pappus-card-variant-${variant}`;
  return mesh;
}

/** 连续的半透明绒球体积，只提供柔软明暗和蓬松轮廓，不用圆点噪声伪装细节。 */
function createHeroVelvetVolume(radiusScale: number, isDark: boolean, compact: boolean): THREE.Mesh {
  const geometry = new THREE.SphereGeometry(.665 * radiusScale, compact ? 34 : 52, compact ? 24 : 38);
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthTest: true,
    depthWrite: false,
    side: THREE.FrontSide,
    toneMapped: false,
    blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      baseColor: { value: new THREE.Color(isDark ? 0xb7c9e5 : 0xf7f3e7) },
      rimColor: { value: new THREE.Color(isDark ? 0xf6f8ff : 0xfffdf7) },
      centerAlpha: { value: isDark ? .46 : .36 },
      rimAlpha: { value: isDark ? .01 : .008 },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPosition;
      varying vec3 vObjectPosition;
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vNormalView = normalize(normalMatrix * normal);
        vViewPosition = -mvPosition.xyz;
        vObjectPosition = position;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform vec3 baseColor;
      uniform vec3 rimColor;
      uniform float centerAlpha;
      uniform float rimAlpha;
      varying vec3 vNormalView;
      varying vec3 vViewPosition;
      varying vec3 vObjectPosition;
      void main() {
        float facing = abs(dot(normalize(vNormalView), normalize(vViewPosition)));
        float rim = pow(1.0 - facing, 2.4);
        float center = pow(facing, 2.1);
        float weave = sin(vObjectPosition.x * 31.0 + vObjectPosition.y * 17.0)
          * sin(vObjectPosition.z * 27.0 - vObjectPosition.y * 13.0);
        float softness = 0.965 + weave * 0.035;
        vec3 color = mix(baseColor, rimColor, center * .72);
        float alpha = (centerAlpha * center + rim * rimAlpha) * softness;
        gl_FragColor = vec4(color, alpha);
      }
    `,
  });
  const shell = new THREE.Mesh(geometry, material);
  shell.scale.set(1, 1.025, .985);
  shell.name = 'memory-planet-hero-velvet-volume';
  shell.renderOrder = -2;
  return shell;
}

/** 真正生长在球壳上的弯曲细丝，让轮廓先呈现轻盈绒毛，而不是重复图标。 */
export function createHeroWispyFibers(radiusScale: number, isDark: boolean, compact: boolean, seedSalt: number): THREE.LineSegments {
  const positions: number[] = [];
  const count = compact ? 920 : 1580;
  const yAxis = new THREE.Vector3(0, 1, 0);
  for (let index = 0; index < count; index += 1) {
    const normal = direction(index + seedSalt, 2251 + seedSalt);
    const reference = Math.abs(normal.y) < .86 ? yAxis : new THREE.Vector3(1, 0, 0);
    const tangentA = new THREE.Vector3().crossVectors(normal, reference).normalize();
    const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();
    const angle = hash(index + seedSalt, 2267) * TAU;
    const tangent = tangentA.multiplyScalar(Math.cos(angle)).addScaledVector(tangentB, Math.sin(angle)).normalize();
    const baseRadius = (.54 + hash(index + seedSalt, 2273) * .18) * radiusScale;
    const start = normal.clone().multiplyScalar(baseRadius);
    const longFiber = hash(index + seedSalt, 2281) > .78;
    const length = ((longFiber ? .082 : .032) + hash(index + seedSalt, 2287) * (longFiber ? .075 : .055)) * radiusScale;
    const curl = (hash(index + seedSalt, 2293) - .5) * length * .38;
    const middle = start.clone()
      .addScaledVector(tangent, length * .5)
      .addScaledVector(normal, length * (longFiber ? .24 : .16))
      .addScaledVector(tangentB, curl);
    const tip = start.clone()
      .addScaledVector(tangent, length)
      .addScaledVector(normal, length * (longFiber ? .55 : .34))
      .addScaledVector(tangentB, curl * .35);
    positions.push(start.x, start.y, start.z, middle.x, middle.y, middle.z, middle.x, middle.y, middle.z, tip.x, tip.y, tip.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const fibers = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
    color: isDark ? 0xf2f6ff : 0xfffdf7,
    transparent: true,
    opacity: isDark ? .045 : .04,
    depthTest: true,
    depthWrite: false,
    blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    toneMapped: false,
  }));
  fibers.name = 'memory-planet-hero-wispy-fibers';
  return fibers;
}

/**
 * 为每颗记忆行星生成稳定但不同的程序化表面贴图。贴图只表达所属分类的色彩和行星质感，
 * 不承载额外数据；真实数值仍由调用方的行星、卫星和文字索引表达。
 */
export function createMemoryPlanetTexture(color: THREE.Color, isDark: boolean, seedSalt = 0): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const context = canvas.getContext('2d');
  if (context) {
    const base = color.clone().lerp(new THREE.Color(isDark ? 0x10162d : 0xd8e9ec), isDark ? .44 : .46);
    const highlight = color.clone().lerp(new THREE.Color(0xffffff), isDark ? .58 : .62);
    const shadow = color.clone().lerp(new THREE.Color(isDark ? 0x050816 : 0x587682), isDark ? .7 : .28);
    const gradient = context.createLinearGradient(0, 0, 256, 128);
    gradient.addColorStop(0, `#${shadow.getHexString()}`);
    gradient.addColorStop(.42, `#${base.getHexString()}`);
    gradient.addColorStop(.7, `#${highlight.getHexString()}`);
    gradient.addColorStop(1, `#${shadow.getHexString()}`);
    context.fillStyle = gradient;
    context.fillRect(0, 0, 256, 128);
    context.globalCompositeOperation = isDark ? 'screen' : 'soft-light';
    for (let band = 0; band < 12; band += 1) {
      const y = hash(band + seedSalt, 1201) * 128;
      const amplitude = 2 + hash(band + seedSalt, 1213) * 9;
      context.beginPath();
      for (let x = -8; x <= 264; x += 8) {
        const wave = Math.sin(x * (.035 + hash(band + seedSalt, 1223) * .028) + hash(band + seedSalt, 1231) * TAU) * amplitude;
        if (x < 0) context.moveTo(x, y + wave);
        else context.lineTo(x, y + wave);
      }
      context.strokeStyle = `rgba(255,255,255,${.025 + hash(band + seedSalt, 1249) * .11})`;
      context.lineWidth = .6 + hash(band + seedSalt, 1259) * 2.2;
      context.stroke();
    }
    for (let spot = 0; spot < 28; spot += 1) {
      const x = hash(spot + seedSalt, 1277) * 256;
      const y = hash(spot + seedSalt, 1283) * 128;
      const radius = .25 + hash(spot + seedSalt, 1291) * 1.05;
      context.fillStyle = `rgba(255,255,255,${.025 + hash(spot + seedSalt, 1297) * .08})`;
      context.beginPath();
      context.arc(x, y, radius, 0, TAU);
      context.fill();
    }
    context.globalCompositeOperation = 'source-over';
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = 2;
  return texture;
}

/**
 * 参考Fall伞冠生成真正的绒毛行星。旧版把数百根长柄从球心拉到外壳，近看会像蜘蛛网；
 * 这里让每根绒毛从行星表面长出，只保留短而密的弯曲伞毛和微绒。
 */
function illuminatedFiberMaterial(color: number, opacity: number) {
  const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity, blending: THREE.NormalBlending, depthTest: true, depthWrite: false, toneMapped: false });
  // Keep the fibers softly lit from every angle. A world-space key made the
  // dense center flash as the crown rotated, even though the light source had
  // not changed.
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying float vFiberLight;').replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vec3 radialNormal = normalize(mat3(modelMatrix) * normalize(position));
      float rimLight = pow(1. - abs(radialNormal.z), 2.);
      vFiberLight = .48 + rimLight * .08;
    `);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vFiberLight;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = min(vec3(1.), diffuseColor.rgb * (1.12 + vFiberLight * .2));');
  };
  material.customProgramCacheKey = () => 'starlight-radial-fiber-light-v2';
  return material;
}

export function createLegacyFluffyCrown(
  compact: boolean,
  texture: THREE.Texture,
  palette: GlobePalette,
  options: FluffyCrownOptions = {},
): THREE.Group {
  const crown = new THREE.Group();
  const density = options.density || 'core';
  const seedSalt = options.seedSalt || 0;
  const radiusScale = options.radiusScale ?? 1;
  const fiberLength = options.fiberLength ?? 1;
  const densityScale = options.densityScale ?? 1;
  const gapPhase = options.gapPhase ?? 0;
  const gapStrength = options.gapStrength ?? 1;
  const shape = options.shape ?? [1, 1, 1] as const;
  const isDark = options.isDark ?? false;
  crown.name = `memory-starlight-fluffy-${density}-planet`;
  const surfaceColor = options.surfaceColor ?? palette.core;
  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(.69 * radiusScale, compact ? 28 : 42, compact ? 18 : 28),
    new THREE.MeshStandardMaterial({
      color: surfaceColor,
      map: options.surfaceTexture,
      bumpMap: options.surfaceTexture,
      bumpScale: .035,
      roughness: .91,
      metalness: .015,
      emissive: surfaceColor,
      emissiveIntensity: compact ? .018 : .026,
      transparent: true,
      opacity: density === 'core' ? .014 : (density === 'planet' ? (isDark ? .055 : .045) : .018),
      depthWrite: false,
    }),
  );
  surface.scale.set(shape[0], shape[1], shape[2]);
  surface.name = 'memory-planet-fluffy-inner-volume';
  crown.add(surface);

  const accepted: THREE.Vector3[] = [];
  const baseTargetCount = density === 'core'
    ? (compact ? 360 : 510)
    : density === 'planet'
      ? (compact ? 190 : 255)
      : (compact ? 58 : 86);
  const targetCount = Math.max(36, Math.round(baseTargetCount * densityScale));
  for (let index = 0; accepted.length < targetCount && index < targetCount * 3; index += 1) {
    const vector = direction(index + seedSalt, 17 + seedSalt);
    const gapSignal = Math.sin(vector.x * 7.1 + vector.y * 5.3 + gapPhase) + Math.cos(vector.z * 6.8 - vector.y * 4.4 - gapPhase * .7);
    if (gapSignal > 1.78 - gapStrength * .22 && hash(index + seedSalt, 907) > .56 - gapStrength * .22) continue;
    accepted.push(vector);
  }

  const shafts: number[] = [];
  const fibers: number[] = [];
  const barbs: number[] = [];
  const lights: number[] = [];
  const innerFibers: number[] = [];
  accepted.forEach((vector, tuftIndex) => {
    const saltedIndex = tuftIndex + seedSalt;
    const shellRadius = (.62 + hash(saltedIndex, 911) * .105) * radiusScale;
    const tuftCenter = new THREE.Vector3(vector.x * shape[0], vector.y * shape[1], vector.z * shape[2]).multiplyScalar(shellRadius);
    const anchorRadius = (.105 + hash(saltedIndex, 913) * .075) * radiusScale;
    const anchor = vector.clone().multiplyScalar(anchorRadius);
    const tangentReference = Math.abs(vector.y) > .84 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const tangentA = new THREE.Vector3().crossVectors(vector, tangentReference).normalize();
    const tangentB = new THREE.Vector3().crossVectors(vector, tangentA).normalize();
    const shaftBend = tangentA.clone().multiplyScalar((hash(saltedIndex, 915) - .5) * .035 * radiusScale)
      .addScaledVector(tangentB, (hash(saltedIndex, 917) - .5) * .035 * radiusScale);
    const shaftMiddle = anchor.clone().lerp(tuftCenter, .54).add(shaftBend);
    const beakEnd = tuftCenter.clone().addScaledVector(vector, -.018 * radiusScale);
    shafts.push(
      anchor.x, anchor.y, anchor.z, shaftMiddle.x, shaftMiddle.y, shaftMiddle.z,
      shaftMiddle.x, shaftMiddle.y, shaftMiddle.z, beakEnd.x, beakEnd.y, beakEnd.z,
    );
    for (let layer = 0; layer < (density === 'planet' ? (compact ? 8 : 9) : (compact ? 6 : 7)); layer += 1) {
      const radius = (.08 + layer * .082 + hash(saltedIndex * 7 + layer, 901 + layer) * .09) * radiusScale;
      const start = new THREE.Vector3(vector.x * shape[0], vector.y * shape[1], vector.z * shape[2]).multiplyScalar(radius);
      const innerLength = (.042 + hash(saltedIndex * 11 + layer, 903 + seedSalt) * .078) * radiusScale;
      const angle = hash(saltedIndex * 13 + layer, 905 + seedSalt) * TAU;
      const innerDirection = vector.clone().multiplyScalar(.52)
        .addScaledVector(tangentA, Math.cos(angle) * .62)
        .addScaledVector(tangentB, Math.sin(angle) * .62)
        .normalize();
      const middle = start.clone().addScaledVector(innerDirection, innerLength * .52)
        .addScaledVector(tangentB, (hash(saltedIndex * 17 + layer, 909) - .5) * innerLength * .28);
      const end = start.clone().addScaledVector(innerDirection, innerLength);
      innerFibers.push(
        start.x, start.y, start.z, middle.x, middle.y, middle.z,
        middle.x, middle.y, middle.z, end.x, end.y, end.z,
      );
    }
    const hairCount = density === 'core' ? (compact ? 14 : 18) : density === 'planet' ? (compact ? 12 : 15) : (compact ? 7 : 9);
    for (let hair = 0; hair < hairCount; hair += 1) {
      const hairSeed = saltedIndex * 41 + hair;
      const angle = hair / hairCount * TAU + hash(hairSeed, 919) * .24;
      const spread = ((compact ? .1 : .115) + hash(hairSeed, 929) * (compact ? .14 : .17)) * fiberLength * radiusScale;
      const length = ((compact ? .19 : .215) + hash(hairSeed, 937) * (compact ? .2 : .235)) * fiberLength * radiusScale;
      const side = tangentA.clone().multiplyScalar(Math.cos(angle) * spread).addScaledVector(tangentB, Math.sin(angle) * spread);
      const end = tuftCenter.clone().addScaledVector(vector, length).add(side);
      const middle = tuftCenter.clone().lerp(end, .52).addScaledVector(vector, (.035 + hash(hairSeed, 947) * .055) * radiusScale);
      const curve = new THREE.QuadraticBezierCurve3(tuftCenter, middle, end);
      let previous = curve.getPoint(0);
      const segmentCount = compact ? 4 : 5;
      for (let segment = 1; segment <= segmentCount; segment += 1) {
        const point = curve.getPoint(segment / segmentCount);
        fibers.push(previous.x, previous.y, previous.z, point.x, point.y, point.z);
        previous = point;
      }
      const barbCount = density === 'core' ? (compact ? 3 : 4) : density === 'planet' ? (compact ? 3 : 4) : (compact ? 2 : 3);
      for (let barb = 1; barb <= barbCount; barb += 1) {
        const t = .42 + barb * (.48 / barbCount);
        const point = curve.getPoint(t);
        const tangent = curve.getTangent(t).normalize();
        const normal = new THREE.Vector3().crossVectors(tangent, vector).normalize();
        if (normal.lengthSq() < .1) normal.copy(tangentA);
        const barbLength = (.013 + barb * .009) * radiusScale * (.78 + hash(saltedIndex * 83 + hair * 7 + barb, 943) * .48);
        const bias = end.clone().sub(tuftCenter).normalize().multiplyScalar(barbLength * .38);
        const left = point.clone().addScaledVector(normal, barbLength).add(bias);
        const right = point.clone().addScaledVector(normal, -barbLength).add(bias);
        barbs.push(point.x, point.y, point.z, left.x, left.y, left.z, point.x, point.y, point.z, right.x, right.y, right.z);
      }
      if (hair % 3 === 0) lights.push(end.x, end.y, end.z);
    }
  });

  const addSegments = (positions: number[], material: THREE.Material, name: string) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(geometry, material);
    lines.name = name;
    crown.add(lines);
  };
  addSegments(shafts, new THREE.LineBasicMaterial({ color: palette.shaft, transparent: true, opacity: density === 'core' ? (isDark ? .052 : .042) : (isDark ? .075 : .06), blending: THREE.NormalBlending, depthTest: true, depthWrite: false, toneMapped: false }), 'memory-planet-radial-seed-stems');
  addSegments(fibers, isDark ? illuminatedFiberMaterial(palette.fiber, density === 'core' ? .25 : .3) : new THREE.LineBasicMaterial({ color: palette.fiber, transparent: true, opacity: density === 'core' ? .255 : .32, blending: THREE.NormalBlending, depthTest: true, depthWrite: false, toneMapped: false }), 'memory-planet-outer-local-pappus-hairs');
  addSegments(barbs, isDark ? illuminatedFiberMaterial(palette.barb, density === 'core' ? .19 : .23) : new THREE.LineBasicMaterial({ color: palette.barb, transparent: true, opacity: density === 'core' ? .19 : .23, blending: THREE.NormalBlending, depthTest: true, depthWrite: false, toneMapped: false }), 'memory-planet-middle-local-pappus-hairs');
  addSegments(innerFibers, new THREE.LineBasicMaterial({ color: palette.fluff, transparent: true, opacity: density === 'core' ? (isDark ? .105 : .09) : (isDark ? .12 : .105), blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending, depthTest: true, depthWrite: false, toneMapped: false }), 'memory-planet-continuous-velvet-undercoat');

  const lightGeometry = new THREE.BufferGeometry();
  lightGeometry.setAttribute('position', new THREE.Float32BufferAttribute(lights, 3));
  const restrainedFiberLight = new THREE.Points(lightGeometry, new THREE.PointsMaterial({ color: palette.fluff, map: texture, alphaMap: texture, size: compact ? .018 : .022, sizeAttenuation: true, transparent: true, opacity: density === 'core' ? .085 : .12, blending: THREE.NormalBlending, depthWrite: false }));
  restrainedFiberLight.name = 'memory-planet-dense-fuzz-lights';
  crown.add(restrainedFiberLight);
  const haloOpacity = density === 'core'
    ? (compact ? .009 : .014)
    : (isDark ? (compact ? .048 : .06) : (compact ? .032 : .044));
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: palette.halo, transparent: true, opacity: haloOpacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar((compact ? 2.15 : 2.38) * radiusScale);
  halo.name = 'memory-planet-thin-edge-halo';
  crown.add(halo);
  const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: palette.fluff, transparent: true, opacity: compact ? .034 : .046, blending: THREE.NormalBlending, depthWrite: false }));
  heartGlow.scale.setScalar((compact ? .82 : .96) * radiusScale);
  heartGlow.name = 'starlight-memory-heart-glow';
  crown.add(heartGlow);
  return crown;
}

/**
 * 一朵可读的Fall种子头：小花托、向外伸出的细喙，以及落在细喙末端的伞状冠毛。
 * 冠毛只挑少量种子完整绘制，并保留两个连续缺口；不会再把数千根短毛和噪点糊成霉斑。
 */
export function createFluffyCrown(
  compact: boolean,
  texture: THREE.Texture,
  palette: GlobePalette,
  options: FluffyCrownOptions = {},
): THREE.Group {
  const crown = new THREE.Group();
  const density = options.density || 'core';
  const seedSalt = options.seedSalt || 0;
  const radiusScale = options.radiusScale ?? 1;
  const fiberLength = options.fiberLength ?? 1;
  const densityScale = options.densityScale ?? 1;
  const gapPhase = options.gapPhase ?? 0;
  const gapStrength = options.gapStrength ?? 1;
  const surfaceColor = options.surfaceColor ?? palette.core;
  crown.name = `memory-starlight-seed-head-${density}`;

  const receptacle = new THREE.Mesh(
    new THREE.SphereGeometry(.14 * radiusScale, compact ? 18 : 24, compact ? 12 : 16),
    new THREE.MeshStandardMaterial({
      color: surfaceColor,
      map: options.surfaceTexture,
      roughness: .84,
      metalness: .02,
      emissive: surfaceColor,
      emissiveIntensity: compact ? .08 : .11,
      transparent: true,
      opacity: .86,
    }),
  );
  receptacle.scale.set(1, .86, 1);
  receptacle.name = 'starlight-receptacle';
  crown.add(receptacle);

  const baseTargetCount = density === 'core'
    ? (compact ? 54 : 82)
    : density === 'planet'
      ? (compact ? 38 : 56)
      : (compact ? 22 : 30);
  const targetCount = Math.max(18, Math.round(baseTargetCount * densityScale));
  const candidateCount = Math.max(targetCount * 2, 48);
  const accepted: THREE.Vector3[] = [];
  for (let index = 0; accepted.length < targetCount && index < candidateCount; index += 1) {
    const vector = seedHeadDirection(index, candidateCount, seedSalt);
    const azimuth = Math.atan2(vector.z, vector.x);
    const primaryDelta = Math.abs(Math.atan2(Math.sin(azimuth - gapPhase), Math.cos(azimuth - gapPhase)));
    const secondaryPhase = gapPhase + 2.18;
    const secondaryDelta = Math.abs(Math.atan2(Math.sin(azimuth - secondaryPhase), Math.cos(azimuth - secondaryPhase)));
    const primaryGap = primaryDelta < .22 + gapStrength * .1 && vector.y > -.5;
    const secondaryGap = secondaryDelta < .1 + gapStrength * .045 && vector.y < .48;
    if (primaryGap || secondaryGap) continue;
    accepted.push(vector);
  }

  const beaks: number[] = [];
  const pappusHairs: number[] = [];
  const hubs: number[] = [];
  const achenes: number[] = [];
  const fullPappusTarget = density === 'core' ? (compact ? 15 : 24) : (compact ? 10 : 16);
  const pappusStride = Math.max(1, Math.round(accepted.length / fullPappusTarget));
  accepted.forEach((vector, seedIndex) => {
    const saltedIndex = seedIndex + seedSalt;
    const baseRadius = (.115 + hash(saltedIndex, 911) * .035) * radiusScale;
    const hubRadius = (.68 + hash(saltedIndex, 913) * .09) * radiusScale;
    const base = vector.clone().multiplyScalar(baseRadius);
    const hub = vector.clone().multiplyScalar(hubRadius);
    const tangentA = new THREE.Vector3().crossVectors(vector, Math.abs(vector.y) > .84 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0)).normalize();
    const tangentB = new THREE.Vector3().crossVectors(vector, tangentA).normalize();
    const bend = tangentA.clone().multiplyScalar((hash(saltedIndex, 917) - .5) * .045 * radiusScale)
      .addScaledVector(tangentB, (hash(saltedIndex, 919) - .5) * .045 * radiusScale);
    const middle = base.clone().lerp(hub, .52).add(bend);
    beaks.push(base.x, base.y, base.z, middle.x, middle.y, middle.z, middle.x, middle.y, middle.z, hub.x, hub.y, hub.z);
    achenes.push(base.x, base.y, base.z);
    if (seedIndex % pappusStride !== 0 && seedIndex % 11 !== 0) return;
    hubs.push(hub.x, hub.y, hub.z);
    const hairCount = compact ? 10 : 15;
    for (let hair = 0; hair < hairCount; hair += 1) {
      const hairSeed = saltedIndex * 41 + hair;
      const angle = hair / hairCount * TAU + (hash(hairSeed, 929) - .5) * .16;
      const length = (.16 + hash(hairSeed, 937) * .085) * fiberLength * radiusScale;
      const side = tangentA.clone().multiplyScalar(Math.cos(angle) * length).addScaledVector(tangentB, Math.sin(angle) * length);
      const end = hub.clone().add(side).addScaledVector(vector, length * (.09 + hash(hairSeed, 941) * .09));
      const hairMiddle = hub.clone().lerp(end, .56).addScaledVector(vector, length * .035);
      pappusHairs.push(hub.x, hub.y, hub.z, hairMiddle.x, hairMiddle.y, hairMiddle.z, hairMiddle.x, hairMiddle.y, hairMiddle.z, end.x, end.y, end.z);
    }
  });

  crown.add(volumeFibers(beaks, palette.beak, compact ? .34 : .4, compact ? .0036 : .0046, 'starlight-seed-beaks'));
  const pappusGeometry = new THREE.BufferGeometry();
  pappusGeometry.setAttribute('position', new THREE.Float32BufferAttribute(pappusHairs, 3));
  const pappus = new THREE.LineSegments(pappusGeometry, lineMaterial(palette.fiber, compact ? .66 : .72));
  pappus.name = 'starlight-pappus-umbrellas';
  crown.add(pappus);

  const acheneGeometry = new THREE.BufferGeometry();
  acheneGeometry.setAttribute('position', new THREE.Float32BufferAttribute(achenes, 3));
  const achenePoints = new THREE.Points(acheneGeometry, new THREE.PointsMaterial({ color: palette.achene, size: compact ? .028 : .034, sizeAttenuation: true, transparent: true, opacity: .86, depthWrite: false }));
  achenePoints.name = 'starlight-achenes';
  crown.add(achenePoints);

  const hubGeometry = new THREE.BufferGeometry();
  hubGeometry.setAttribute('position', new THREE.Float32BufferAttribute(hubs, 3));
  const pappusTexture = options.pappusTexture || texture;
  const hubPoints = new THREE.Points(hubGeometry, new THREE.PointsMaterial({ color: palette.fluff, map: pappusTexture, alphaMap: pappusTexture, size: compact ? .105 : .14, sizeAttenuation: true, transparent: true, opacity: .72, depthWrite: false }));
  hubPoints.name = 'starlight-pappus-hubs';
  crown.add(hubPoints);

  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: palette.halo, transparent: true, opacity: compact ? .012 : .018, blending: THREE.AdditiveBlending, depthWrite: false }));
  halo.scale.setScalar(compact ? 1.85 : 2.15);
  halo.name = 'starlight-seed-head-halo';
  crown.add(halo);
  const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: palette.fluff, transparent: true, opacity: compact ? .04 : .052, blending: THREE.NormalBlending, depthWrite: false }));
  heartGlow.scale.setScalar(compact ? .52 : .64);
  heartGlow.name = 'starlight-memory-heart-glow';
  crown.add(heartGlow);
  return crown;
}

/** 宏观记忆星球：小花托、细种喙、分层伞毛和局部柔光共同组成Fall。 */
export function createMemoryOrbitPlanetDeprecated(
  compact: boolean,
  glow: THREE.Texture,
  palette: GlobePalette,
  surfaceTexture: THREE.Texture,
  surfaceColor: number,
  radiusScale = 1,
  seedSalt = 0,
  pappusTexture: THREE.Texture = glow,
  softTuftTexture: THREE.Texture = glow,
  tuftSizeScale = 1,
  style: MemoryOrbitPlanetStyle = {},
): THREE.Group {
  const planet = new THREE.Group();
  planet.name = 'memory-orbit-pappus-starlight-planet';
  const isHero = style.role === 'hero';
  const isDark = style.isDark ?? false;
  const isOverview = style.detail === false;
  const variant = Math.abs(style.variant ?? seedSalt) % 5;
  const densityScale = isHero ? 1 : [.78, 1, .66, .9, .74][variant];
  const shape = isHero
    ? [1, 1.03, 1] as const
    : ([[1, 1, 1], [1.08, .9, 1], [.91, 1.16, .96], [1.12, 1.02, .88], [.96, .94, 1.12]] as const)[variant];
  const globe = new THREE.Mesh(
    new THREE.IcosahedronGeometry((isHero ? .028 : .075) * radiusScale, 1),
    new THREE.MeshStandardMaterial({
      color: isHero ? palette.fluff : surfaceColor,
      bumpMap: surfaceTexture,
      bumpScale: .018,
      roughness: .94,
      metalness: .01,
      emissive: isHero ? palette.fluff : surfaceColor,
      emissiveIntensity: isHero ? .48 : (compact ? .2 : .25),
      flatShading: true,
      transparent: true,
      opacity: isHero ? .26 : (compact ? .68 : .76),
      depthWrite: false,
    }),
  );
  globe.name = 'memory-planet-textured-surface';
  if (isHero) {
    (globe.material as THREE.MeshStandardMaterial).depthTest = false;
    globe.renderOrder = 10;
  }
  planet.add(globe);
  if (isHero) {
    const depthMask = new THREE.Mesh(
      new THREE.SphereGeometry(.09 * radiusScale, compact ? 16 : 20, compact ? 10 : 14),
      new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, depthTest: true }),
    );
    depthMask.name = 'memory-planet-hero-depth-mask';
    depthMask.renderOrder = -10;
    planet.add(depthMask);
    planet.add(createHeroVelvetVolume(radiusScale, isDark, compact));
    const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: isDark ? 0xeef4ff : 0xfffbef,
      transparent: true,
      opacity: isDark ? .52 : .92,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    heartGlow.scale.setScalar(.76 * radiusScale);
    heartGlow.name = 'memory-planet-hero-luminous-heart';
    heartGlow.renderOrder = 9;
    planet.add(heartGlow);
    const auraGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: isDark ? 0xcbd9ff : 0xfff6df,
      transparent: true,
      opacity: isDark ? .28 : .34,
      blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    auraGlow.scale.setScalar(1.46 * radiusScale);
    auraGlow.name = 'memory-planet-hero-soft-aura';
    auraGlow.renderOrder = 8;
    planet.add(auraGlow);
  }

  const middleTuftPositions: number[] = [];
  const volumeFluffPositions: number[] = [];
  const outerTuftPositions: number[] = [];
  const stemPositions: number[] = [];
  const middleHairPositions: number[] = [];
  const outerHairPositions: number[] = [];
  const undercoatHairPositions: number[] = [];
  const dustPositions: number[] = [];
  const achenePositions: number[] = [];
  if (isHero) {
    const anchorCount = compact ? 1120 : isOverview ? 1560 : 1780;
    for (let index = 0; index < anchorCount; index += 1) {
      const normal = direction(index + seedSalt, 1861 + seedSalt);
      const innerLayer = hash(index + seedSalt, 1865) < .34;
      const radialDistance = (
        innerLayer
          ? .16 + Math.pow(hash(index + seedSalt, 1867), .86) * .36
          : .46 + Math.pow(hash(index + seedSalt, 1867), .78) * .28
      ) * radiusScale;
      const hub = new THREE.Vector3(normal.x * shape[0], normal.y * shape[1], normal.z * shape[2])
        .multiplyScalar(radialDistance)
        .add(direction(index * 13 + seedSalt, 1871 + seedSalt).multiplyScalar(.009 * radiusScale));
      const base = normal.clone().multiplyScalar((.075 + hash(index + seedSalt, 1873) * .075) * radiusScale);
      const reference = Math.abs(normal.y) < .88 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tangentA = new THREE.Vector3().crossVectors(normal, reference).normalize();
      const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();
      const stemBend = tangentA.clone().multiplyScalar((hash(index + seedSalt, 1877) - .5) * .024 * radiusScale)
        .addScaledVector(tangentB, (hash(index + seedSalt, 1879) - .5) * .024 * radiusScale);
      const beakSamples = 8 + Math.floor(hash(index + seedSalt, 1889) * 5);
      for (let sample = 0; sample < beakSamples; sample += 1) {
        const progress = (sample + .45) / beakSamples;
        const point = base.clone().lerp(hub, progress).addScaledVector(stemBend, Math.sin(progress * Math.PI));
        middleTuftPositions.push(point.x, point.y, point.z);
      }
      achenePositions.push(base.x, base.y, base.z);
      const stemMiddle = base.clone().lerp(hub, .52).add(stemBend);
      stemPositions.push(
        base.x, base.y, base.z,
        stemMiddle.x, stemMiddle.y, stemMiddle.z,
        stemMiddle.x, stemMiddle.y, stemMiddle.z,
        hub.x, hub.y, hub.z,
      );

      outerTuftPositions.push(hub.x, hub.y, hub.z);
      const hairCount = (innerLayer ? 18 : 27) + Math.floor(hash(index + seedSalt, 1891) * (innerLayer ? 11 : 15));
      const gapCenter = hash(index + seedSalt, 1901) * TAU;
      const gapWidth = hash(index + seedSalt, 1907) < .42 ? .48 + hash(index + seedSalt, 1913) * .5 : 0;
      for (let hair = 0; hair < hairCount; hair += 1) {
        const angle = hair / hairCount * TAU + (hash(index * 97 + hair + seedSalt, 1919) - .5) * .34;
        const gapDelta = Math.abs(Math.atan2(Math.sin(angle - gapCenter), Math.cos(angle - gapCenter)));
        if (gapWidth > 0 && gapDelta < gapWidth * .5) continue;
        const tangent = tangentA.clone().multiplyScalar(Math.cos(angle)).addScaledVector(tangentB, Math.sin(angle)).normalize();
        const length = (
          (innerLayer ? .021 : .03)
          + hash(index * 101 + hair + seedSalt, 1931) * (innerLayer ? .034 : .052)
        ) * radiusScale;
        const lift = .46 + hash(index * 103 + hair + seedSalt, 1933) * .46;
        const hairDirection = tangent.multiplyScalar(Math.sqrt(Math.max(.001, 1 - lift * lift)))
          .addScaledVector(normal, lift)
          .normalize();
        const bendA = (hash(index * 107 + hair + seedSalt, 1949) - .5) * length * .54;
        const bendB = (hash(index * 109 + hair + seedSalt, 1951) - .5) * length * .34;
        const curve = tangentA.clone().multiplyScalar(bendA).addScaledVector(tangentB, bendB);
        const middle = hub.clone().addScaledVector(hairDirection, length * .5).add(curve);
        const tip = hub.clone().addScaledVector(hairDirection, length).addScaledVector(curve, .28);
        outerHairPositions.push(
          hub.x, hub.y, hub.z,
          middle.x, middle.y, middle.z,
          middle.x, middle.y, middle.z,
          tip.x, tip.y, tip.z,
        );
        for (let sample = 0; sample < 3; sample += 1) {
          const progress = (sample + 1) / 3;
          const point = hub.clone().lerp(tip, progress).addScaledVector(normal, length * .025 * Math.sin(progress * Math.PI));
          middleTuftPositions.push(point.x, point.y, point.z);
        }
      }
      if (index % 9 === 0 && dustPositions.length / 3 < (compact ? 18 : 26)) dustPositions.push(hub.x, hub.y, hub.z);
    }

    const volumePointCount = compact ? 13800 : isOverview ? 18200 : 20800;
    for (let index = 0; index < volumePointCount; index += 1) {
      const vector = direction(index * 3 + seedSalt, 2371 + seedSalt);
      const randomRadius = hash(index + seedSalt, 2381);
      const radius = .018 + Math.pow(randomRadius, 1.42) * .63;
      const uneven = 1 + (
        Math.sin(vector.x * 5.2 + seedSalt * .009)
        + Math.cos(vector.y * 4.3 - seedSalt * .014)
        + Math.sin(vector.z * 4.8 + seedSalt * .017)
      ) * .012;
      const point = new THREE.Vector3(vector.x * shape[0], vector.y * shape[1], vector.z * shape[2])
        .multiplyScalar(radius * uneven * radiusScale);
      volumeFluffPositions.push(point.x, point.y, point.z);
    }
    const undercoatCount = compact ? 10400 : isOverview ? 14600 : 16800;
    for (let index = 0; index < undercoatCount; index += 1) {
      const normal = direction(index * 7 + seedSalt, 2393 + seedSalt);
      const reference = Math.abs(normal.y) < .86 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tangentA = new THREE.Vector3().crossVectors(normal, reference).normalize();
      const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();
      const angle = hash(index + seedSalt, 2399) * TAU;
      const tangent = tangentA.multiplyScalar(Math.cos(angle)).addScaledVector(tangentB, Math.sin(angle)).normalize();
      const radius = (.035 + Math.pow(hash(index + seedSalt, 2401), 1.12) * .68) * radiusScale;
      const start = new THREE.Vector3(normal.x * shape[0], normal.y * shape[1], normal.z * shape[2]).multiplyScalar(radius);
      const lift = .42 + hash(index + seedSalt, 2407) * .46;
      const fiberDirection = tangent.multiplyScalar(Math.sqrt(Math.max(.001, 1 - lift * lift)))
        .addScaledVector(normal, lift)
        .normalize();
      const length = (.009 + Math.pow(hash(index + seedSalt, 2410), 1.35) * .028) * radiusScale;
      const curl = (hash(index + seedSalt, 2412) - .5) * length * .52;
      const sideCurl = (hash(index + seedSalt, 2413) - .5) * length * .34;
      const middle = start.clone().addScaledVector(fiberDirection, length * .5)
        .addScaledVector(tangentB, curl)
        .addScaledVector(tangentA, sideCurl);
      const tip = start.clone().addScaledVector(fiberDirection, length)
        .addScaledVector(tangentB, curl * .3)
        .addScaledVector(tangentA, sideCurl * .3);
      undercoatHairPositions.push(
        start.x, start.y, start.z,
        middle.x, middle.y, middle.z,
        middle.x, middle.y, middle.z,
        tip.x, tip.y, tip.z,
      );
    }
    const coronaFiberCount = compact ? 320 : isOverview ? 470 : 540;
    for (let index = 0; index < coronaFiberCount; index += 1) {
      const normal = direction(index * 5 + seedSalt, 2411 + seedSalt);
      const reference = Math.abs(normal.y) < .86 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tangentA = new THREE.Vector3().crossVectors(normal, reference).normalize();
      const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();
      const angle = hash(index + seedSalt, 2417) * TAU;
      const tangent = tangentA.multiplyScalar(Math.cos(angle)).addScaledVector(tangentB, Math.sin(angle)).normalize();
      const startRadius = (.61 + hash(index + seedSalt, 2423) * .14) * radiusScale;
      const start = new THREE.Vector3(normal.x * shape[0], normal.y * shape[1], normal.z * shape[2]).multiplyScalar(startRadius);
      const length = (.018 + Math.pow(hash(index + seedSalt, 2437), 1.8) * .052) * radiusScale;
      const curl = (hash(index + seedSalt, 2441) - .5) * length * .16;
      const middle = start.clone()
        .addScaledVector(normal, length * .52)
        .addScaledVector(tangent, length * .08)
        .addScaledVector(tangentB, curl);
      const tip = start.clone()
        .addScaledVector(normal, length)
        .addScaledVector(tangent, length * .16);
      undercoatHairPositions.push(
        start.x, start.y, start.z,
        middle.x, middle.y, middle.z,
        middle.x, middle.y, middle.z,
        tip.x, tip.y, tip.z,
      );
    }
  } else {
    const targetCount = Math.round((compact ? 150 : 210) * densityScale);
    let accepted = 0;
    for (let index = 0; accepted < targetCount && index < targetCount * 3; index += 1) {
      const vector = direction(index + seedSalt, 1703 + seedSalt);
      const azimuth = Math.atan2(vector.z, vector.x);
      const gapA = Math.sin(azimuth * 2.3 + seedSalt * .013) + Math.cos(vector.y * 5.1 - seedSalt * .007);
      const gapB = Math.sin(azimuth * 5.7 - vector.y * 2.4 + seedSalt * .021);
      if ((gapA > [1.16, .98, .54, 1.04, 1.28][variant] && gapB > -.22) || (hash(index + seedSalt, 1721) > [.92, .88, .84, .9, .94][variant] && vector.y > -.58)) continue;
      const isOuter = variant === 2 ? index % 3 !== 0 : index % 4 !== 0;
      const shellRadius = (isOuter ? .65 + hash(index + seedSalt, 1723) * .17 : .34 + Math.pow(hash(index + seedSalt, 1723), .72) * .22) * radiusScale;
      const sideways = direction(index * 7 + seedSalt, 1733 + seedSalt).multiplyScalar(.028 * radiusScale);
      const hub = new THREE.Vector3(vector.x * shape[0], vector.y * shape[1], vector.z * shape[2]).multiplyScalar(shellRadius).add(sideways);
      (isOuter ? outerTuftPositions : middleTuftPositions).push(hub.x, hub.y, hub.z);
      const baseRadius = (.08 + hash(index + seedSalt, 1741) * .07) * radiusScale;
      const base = vector.clone().multiplyScalar(baseRadius);
      const stemEnd = hub.clone().addScaledVector(vector, -.018 * radiusScale);
      stemPositions.push(base.x, base.y, base.z, stemEnd.x, stemEnd.y, stemEnd.z);
      achenePositions.push(base.x, base.y, base.z);
      const reference = Math.abs(vector.y) < .88 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tangentA = new THREE.Vector3().crossVectors(vector, reference).normalize();
      const tangentB = new THREE.Vector3().crossVectors(vector, tangentA).normalize();
      const hairCount = isOuter ? (compact ? 10 : 14) : (compact ? 7 : 10);
      const hairTarget = isOuter ? outerHairPositions : middleHairPositions;
      for (let hair = 0; hair < hairCount; hair += 1) {
        if (hash(index * 97 + hair + seedSalt, 1739) > .88) continue;
        const hairAngle = hair / hairCount * TAU + (hash(index * 101 + hair + seedSalt, 1747) - .5) * .2;
        const tangent = tangentA.clone().multiplyScalar(Math.cos(hairAngle)).addScaledVector(tangentB, Math.sin(hairAngle));
        const variantLength = [.94, .82, 1.2, 1.04, 1.12][variant];
        const hairLength = ((isOuter ? .034 : .024) + hash(index * 103 + hair + seedSalt, 1753) * (isOuter ? .035 : .026)) * radiusScale * variantLength;
        const lift = .34 + hash(index * 105 + hair + seedSalt, 1757) * .42;
        const hairDirection = tangent.multiplyScalar(Math.sqrt(Math.max(.001, 1 - lift * lift)))
          .addScaledVector(vector, lift)
          .normalize();
        const bend = (hash(index * 107 + hair + seedSalt, 1759) - .5) * hairLength * .2;
        const middle = hub.clone().addScaledVector(hairDirection, hairLength * .5).addScaledVector(tangentB, bend);
        const tip = hub.clone().addScaledVector(hairDirection, hairLength).addScaledVector(tangentB, bend * .3);
        hairTarget.push(hub.x, hub.y, hub.z, middle.x, middle.y, middle.z, middle.x, middle.y, middle.z, tip.x, tip.y, tip.z);
      }
      accepted += 1;
    }
    const dustCount = compact ? 24 : 36;
    for (let index = 0; index < dustCount; index += 1) {
      const vector = direction(index + seedSalt * 3, 1801 + seedSalt);
      const radius = (.12 + Math.pow(hash(index + seedSalt, 1811), .58) * .48) * radiusScale;
      const drift = direction(index * 5 + seedSalt, 1823).multiplyScalar(.018 * radiusScale);
      vector.multiplyScalar(radius).add(drift);
      dustPositions.push(vector.x, vector.y, vector.z);
    }
    const undercoatCount = Math.round((compact ? 1320 : 1980) * densityScale);
    for (let index = 0; index < undercoatCount; index += 1) {
      const normal = direction(index * 7 + seedSalt, 1847 + seedSalt);
      const reference = Math.abs(normal.y) < .86 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const tangentA = new THREE.Vector3().crossVectors(normal, reference).normalize();
      const tangentB = new THREE.Vector3().crossVectors(normal, tangentA).normalize();
      const angle = hash(index + seedSalt, 1849) * TAU;
      const tangent = tangentA.multiplyScalar(Math.cos(angle)).addScaledVector(tangentB, Math.sin(angle)).normalize();
      const radius = (.08 + Math.pow(hash(index + seedSalt, 1853), 1.05) * .63) * radiusScale;
      const start = new THREE.Vector3(normal.x * shape[0], normal.y * shape[1], normal.z * shape[2]).multiplyScalar(radius);
      const lift = .38 + hash(index + seedSalt, 1861) * .48;
      const fiberDirection = tangent.multiplyScalar(Math.sqrt(Math.max(.001, 1 - lift * lift)))
        .addScaledVector(normal, lift)
        .normalize();
      const length = (.015 + hash(index + seedSalt, 1867) * .034) * radiusScale;
      const curve = tangentB.clone().multiplyScalar((hash(index + seedSalt, 1871) - .5) * length * .55);
      const middle = start.clone().addScaledVector(fiberDirection, length * .5).add(curve);
      const tip = start.clone().addScaledVector(fiberDirection, length).addScaledVector(curve, .28);
      undercoatHairPositions.push(
        start.x, start.y, start.z,
        middle.x, middle.y, middle.z,
        middle.x, middle.y, middle.z,
        tip.x, tip.y, tip.z,
      );
    }
  }

  const acheneGeometry = new THREE.BufferGeometry();
  acheneGeometry.setAttribute('position', new THREE.Float32BufferAttribute(achenePositions, 3));
  const achenes = new THREE.Points(acheneGeometry, new THREE.PointsMaterial({ color: palette.achene, size: isHero ? (compact ? .007 : .009) : (compact ? .018 : .022), sizeAttenuation: true, transparent: true, opacity: isHero ? .2 : .62, depthWrite: false }));
  achenes.name = 'memory-planet-seed-achenes';
  planet.add(achenes);

  const stemGeometry = new THREE.BufferGeometry();
  stemGeometry.setAttribute('position', new THREE.Float32BufferAttribute(stemPositions, 3));
  const stems = new THREE.LineSegments(stemGeometry, new THREE.LineBasicMaterial({
    color: palette.beak,
    transparent: true,
    opacity: isHero ? (isDark ? .058 : .05) : (compact ? .055 : .075),
    blending: isHero && isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  }));
  stems.name = 'memory-planet-radial-seed-stems';
  planet.add(stems);

  const middleHairGeometry = new THREE.BufferGeometry();
  middleHairGeometry.setAttribute('position', new THREE.Float32BufferAttribute(middleHairPositions, 3));
  const middleHairs = new THREE.LineSegments(middleHairGeometry, new THREE.LineBasicMaterial({
    color: palette.fiber,
    transparent: true,
    opacity: isHero ? (isOverview ? (isDark ? .15 : .065) : (isDark ? .14 : .075)) : (compact ? .12 : .16),
    blending: THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  }));
  middleHairs.name = 'memory-planet-middle-local-pappus-hairs';
  planet.add(middleHairs);

  const outerHairGeometry = new THREE.BufferGeometry();
  outerHairGeometry.setAttribute('position', new THREE.Float32BufferAttribute(outerHairPositions, 3));
  const outerHairs = new THREE.LineSegments(outerHairGeometry, new THREE.LineBasicMaterial({
    color: isHero ? palette.fluff : palette.fluff,
    transparent: true,
    opacity: isHero ? (isDark ? .12 : .09) : (compact ? .22 : .27),
    blending: isHero && isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  }));
  outerHairs.name = 'memory-planet-outer-local-pappus-hairs';
  planet.add(outerHairs);

  if (undercoatHairPositions.length) {
    const undercoatGeometry = new THREE.BufferGeometry();
    undercoatGeometry.setAttribute('position', new THREE.Float32BufferAttribute(undercoatHairPositions, 3));
    const undercoatHairs = new THREE.LineSegments(undercoatGeometry, new THREE.LineBasicMaterial({
      color: isHero ? (isDark ? 0xf4f7ff : 0xfffdf7) : palette.fiber,
      transparent: true,
      opacity: isHero ? (isDark ? .15 : .1) : (compact ? .2 : .24),
      blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
      toneMapped: false,
    }));
    undercoatHairs.name = isHero
      ? 'memory-planet-hero-continuous-velvet-undercoat'
      : 'memory-planet-continuous-velvet-undercoat';
    planet.add(undercoatHairs);
  }

  const middleGeometry = new THREE.BufferGeometry();
  middleGeometry.setAttribute('position', new THREE.Float32BufferAttribute(middleTuftPositions, 3));
  const pointSizeScale = Math.max(.52, tuftSizeScale);
  const middleMaterial = isHero
    ? new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      toneMapped: false,
      uniforms: {
        fluffColor: { value: new THREE.Color(isDark ? 0xf1f4f6 : 0xfffdf5) },
        pointSize: { value: (compact ? .015 : .018) * pointSizeScale },
        fluffOpacity: { value: isDark ? .065 : .07 },
        fluffRadius: { value: Math.max(.001, radiusScale) },
      },
      vertexShader: `
        uniform float pointSize;
        uniform float fluffRadius;
        varying float vVariation;
        varying float vCoreLight;
        void main() {
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          float randomValue = fract(sin(dot(position.xy + position.z, vec2(12.9898, 78.233))) * 43758.5453);
          vVariation = .78 + randomValue * .36;
          float normalizedRadius = length(position) / fluffRadius;
          vCoreLight = 1.0 - smoothstep(.18, .68, normalizedRadius);
          gl_PointSize = pointSize * vVariation * (.84 + vCoreLight * .42) * (220.0 / max(1.0, -mvPosition.z));
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: `
        uniform vec3 fluffColor;
        uniform float fluffOpacity;
        varying float vVariation;
        varying float vCoreLight;
        void main() {
          vec2 centered = gl_PointCoord - .5;
          float radius = dot(centered, centered);
          if (radius > .25) discard;
          float pearl = exp(-radius * 24.0);
          float halo = exp(-radius * 8.0) * .16;
          float alpha = (pearl + halo) * fluffOpacity * vVariation * (.55 + vCoreLight * .78);
          if (alpha < .008) discard;
          gl_FragColor = vec4(fluffColor, alpha);
        }
      `,
    })
    : new THREE.PointsMaterial({
      color: palette.fiber,
      map: softTuftTexture,
      alphaMap: softTuftTexture,
      size: (compact ? .14 : .17) * pointSizeScale,
      sizeAttenuation: true,
      transparent: true,
      opacity: compact ? .025 : .035,
      blending: THREE.NormalBlending,
      depthTest: true,
      depthWrite: false,
    });
  const middleTufts = new THREE.Points(middleGeometry, middleMaterial);
  middleTufts.name = 'memory-planet-middle-soft-tufts';
  planet.add(middleTufts);

  if (isHero) {
    const volumeGeometry = new THREE.BufferGeometry();
    volumeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(volumeFluffPositions, 3));
    const volumeMaterial = (middleMaterial as THREE.ShaderMaterial).clone();
    volumeMaterial.uniforms.pointSize.value = (compact ? .012 : .014) * pointSizeScale;
    volumeMaterial.uniforms.fluffOpacity.value = isDark ? .045 : .05;
    const volumeFluff = new THREE.Points(volumeGeometry, volumeMaterial);
    volumeFluff.name = 'memory-planet-hero-pearl-fluff-volume';
    planet.add(volumeFluff);
  }

  const outerGeometry = new THREE.BufferGeometry();
  outerGeometry.setAttribute('position', new THREE.Float32BufferAttribute(outerTuftPositions, 3));
  const outerTufts = new THREE.Points(outerGeometry, new THREE.PointsMaterial({
    color: isHero && !isDark ? palette.fiber : palette.fluff,
    map: isHero ? pappusTexture : variant === 3 || variant === 4 ? softTuftTexture : pappusTexture,
    size: (isHero ? (compact ? .096 : isOverview ? .09 : .094) : (compact ? .12 : .14)) * pointSizeScale,
    sizeAttenuation: true,
    transparent: true,
    opacity: isHero ? (isDark ? .009 : .032) : (compact ? .025 : .035),
    blending: isHero && isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: false,
  }));
  outerTufts.name = 'memory-planet-readable-pappus-crown';
  planet.add(outerTufts);

  const dustGeometry = new THREE.BufferGeometry();
  dustGeometry.setAttribute('position', new THREE.Float32BufferAttribute(dustPositions, 3));
  const dust = new THREE.Points(dustGeometry, new THREE.PointsMaterial({
    color: palette.halo,
    map: glow,
    alphaMap: isHero ? null : glow,
    alphaTest: isHero ? .08 : 0,
    size: isHero ? (compact ? .012 : .016) * radiusScale : (compact ? .042 : .05) * pointSizeScale,
    sizeAttenuation: true,
    transparent: true,
    opacity: isHero ? (isDark ? .24 : .22) : (compact ? .075 : .1),
    blending: THREE.NormalBlending,
    depthWrite: false,
  }));
  dust.name = 'memory-planet-velvet-dust';
  planet.add(dust);

  if (!isHero) {
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: palette.halo, transparent: true, opacity: compact ? .022 : .03, blending: THREE.NormalBlending, depthWrite: false }));
    halo.scale.setScalar(1.48 * radiusScale);
    halo.name = 'memory-planet-thin-edge-halo';
    planet.add(halo);
  }

  if (!isHero && (variant === 1 || variant === 4)) {
    const ringGroup = new THREE.Group();
    const ringTilt = .68 + variant * .04;
    for (let lane = 0; lane < 2; lane += 1) {
      const ringRadius = (1.01 + lane * .095) * radiusScale;
      const makeArc = (start: number, end: number, opacity: number, name: string) => {
        const points = Array.from({ length: 49 }, (_, index) => {
          const angle = start + index / 48 * (end - start);
          return new THREE.Vector3(Math.cos(angle) * ringRadius, Math.sin(angle) * ringRadius * .36, 0);
        });
        const arc = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: palette.halo, transparent: true, opacity, depthWrite: false }),
        );
        arc.name = name;
        ringGroup.add(arc);
      };
      makeArc(0, Math.PI, .065, 'memory-planet-orbital-ring-back-' + (lane + 1));
      makeArc(Math.PI, TAU, lane ? .15 : .22, 'memory-planet-orbital-ring-front-' + (lane + 1));
    }
    const ringDustPoints = Array.from({ length: 14 }, (_, index) => {
      const angle = Math.PI + index / 13 * Math.PI;
      const lane = index % 2;
      return new THREE.Vector3(Math.cos(angle) * (1.01 + lane * .095) * radiusScale, Math.sin(angle) * (1.01 + lane * .095) * radiusScale * .36, 0);
    });
    const ringDust = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(ringDustPoints),
      new THREE.PointsMaterial({ color: palette.fluff, map: glow, alphaMap: glow, size: .035 * radiusScale, transparent: true, opacity: .16, depthWrite: false }),
    );
    ringDust.name = 'memory-planet-orbital-ring-seed-dust';
    ringGroup.add(ringDust);
    ringGroup.rotation.set(ringTilt, .18, -.22 + variant * .06);
    ringGroup.name = 'memory-planet-orbital-ring';
    planet.add(ringGroup);
  }
  return planet;
}

/**
 * 当前正式的Fall星球。它沿用旧记忆生态里已经验证过的“长弯伞毛 + 双侧微绒 +
 * 微弱径向种柄”结构，而不是再用成千上万颗圆点填成发光球。所有细丝都在真实三维坐标中，
 * 因而旋转时会产生前后遮挡和视差；昼夜只改变材质，不改变结构。
 */
export function createMemoryOrbitPlanet(
  compact: boolean,
  glow: THREE.Texture,
  palette: GlobePalette,
  surfaceTexture: THREE.Texture,
  surfaceColor: number,
  radiusScale = 1,
  seedSalt = 0,
  pappusTexture: THREE.Texture = glow,
  softTuftTexture: THREE.Texture = glow,
  tuftSizeScale = 1,
  style: MemoryOrbitPlanetStyle = {},
): THREE.Group {
  const planet = new THREE.Group();
  planet.name = 'memory-orbit-pappus-starlight-planet';
  const isHero = style.role === 'hero';
  const isDark = style.isDark ?? false;
  const variant = Math.abs(style.variant ?? seedSalt) % 5;
  const shape = isHero
    ? [1, 1.035, 1] as const
    : ([[1.07, .95, 1], [1.24, .86, 1.02], [.9, 1.22, .9], [1.18, 1, .78], [.94, .92, 1.22]] as const)[variant];
  // Category worlds must hold up next to the hero when the camera reaches L1.
  // These are batched line/point buffers, so multiplying geometry density does
  // not multiply draw calls or trigger the PWA wireframe fallback.
  const variantDensity = [1.78, 1.68, 1.64, 1.73, 1.66][variant];
  const variantLength = [.82, 1.06, 1.2, .92, 1.12][variant];
  const tint = new THREE.Color(surfaceColor);
  const categoryInnerLight = isDark ? .05 : .36;
  const localPalette: GlobePalette = isHero ? palette : {
    ...palette,
    shaft: new THREE.Color(palette.shaft).lerp(tint, isDark ? .52 : .4).getHex(),
    fiber: new THREE.Color(palette.fiber).lerp(tint, isDark ? .64 : .5).getHex(),
    barb: new THREE.Color(palette.barb).lerp(tint, isDark ? .58 : .46).getHex(),
    fluff: new THREE.Color(palette.fluff).lerp(tint, isDark ? .45 : .34).getHex(),
    halo: new THREE.Color(palette.halo).lerp(tint, isDark ? .82 : .68).getHex(),
  };

  const crown = createLegacyFluffyCrown(compact, glow, localPalette, {
    // All category crowns use the same local-pappus construction as the hero.
    // Shape, tint and fibre length still distinguish them, but the rendering
    // and glow logic no longer collapses into a hollow additive shell.
    density: 'core',
    seedSalt,
    surfaceTexture,
    surfaceColor,
    radiusScale,
    fiberLength: isHero ? 1.08 : variantLength * 1.02,
    densityScale: isHero ? (compact ? 1.18 : 1.25) : variantDensity,
    gapPhase: variant * 1.17 + seedSalt * .003,
    gapStrength: isHero ? .16 : [.07, .11, .15, .09, .13][variant],
    pappusTexture,
    shape,
    isDark,
  });
  crown.name = isHero ? 'memory-planet-hero-pappus-shell' : 'memory-planet-proven-fluffy-crown';
  // Inner radial filaments also accumulate light. Dimming the central sprite
  // alone leaves their additive white patch untouched, especially at night.
  if (!isHero) {
    for (const name of ['memory-planet-continuous-velvet-undercoat', 'memory-planet-dense-fuzz-lights', 'starlight-memory-heart-glow']) {
      const object = crown.getObjectByName(name) as THREE.LineSegments | THREE.Points | THREE.Sprite | undefined;
      if (object && !Array.isArray(object.material)) object.material.opacity *= categoryInnerLight;
    }
  }
  if (isHero && !isDark) {
    // The day hero should read as soft white pappus, not as a blue wire ball.
    crown.traverse((object) => {
      if (!(object instanceof THREE.LineSegments)) return;
      const material = object.material as THREE.LineBasicMaterial;
      material.opacity *= .42;
    });
  } else if (!isHero && !isDark) {
    // Use the hero's balance of visible hairs and illuminated inner pappus.
    crown.traverse((object) => {
      if (!(object instanceof THREE.LineSegments)) return;
      const material = object.material as THREE.LineBasicMaterial;
      material.opacity *= .48;
    });
  }
  planet.add(crown);

  {
    // Hero and category worlds share one luminous pappus-volume construction.
    // Only density, tint and shape vary; this prevents the surrounding worlds
    // from turning into hollow wire shells or dark solid discs at overview size.
    const heroFluffPositions: THREE.Vector3[] = [];
    const heroFluffCount = compact ? 1250 : 1900;
    for (let index = 0; index < heroFluffCount; index += 1) {
      const normal = direction(index + seedSalt * 5, 2707 + seedSalt);
      const radius = (.1 + Math.pow(hash(index + seedSalt, 2711), .72) * .61) * radiusScale;
      heroFluffPositions.push(new THREE.Vector3(
        normal.x * shape[0] * radius,
        normal.y * shape[1] * radius,
        normal.z * shape[2] * radius,
      ));
    }
    const heroFluff = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(heroFluffPositions),
      new THREE.PointsMaterial({
        color: isHero
          ? (isDark ? 0xf1f5ff : 0xfffffb)
          : new THREE.Color(surfaceColor).lerp(new THREE.Color(0xffffff), isDark ? .68 : .78),
        map: pappusTexture,
        alphaMap: pappusTexture,
        size: (compact ? .14 : .17) * radiusScale * tuftSizeScale,
        sizeAttenuation: true,
        transparent: true,
        opacity: isHero ? (isDark ? .08 : .52) : (isDark ? .12 : .46) * categoryInnerLight,
        blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    heroFluff.name = isHero ? 'memory-planet-hero-luminous-pappus-volume' : 'memory-planet-category-luminous-pappus-volume';
    planet.add(heroFluff);
  }

  const heartRadius = .052 * radiusScale;
  const heartColor = isHero ? new THREE.Color(palette.fluff) : tint.clone().lerp(new THREE.Color(0xffffff), .86);
  // The hero core is a real faceted 3D object, but its luminance must not
  // depend on which face happens to point at the key light while the planet
  // rotates.  An emissive-dominant material keeps the glow steady; category
  // hearts retain their softer, lower-intensity shading and color variation.
  const heartMaterial = new THREE.MeshStandardMaterial({
    color: heartColor,
    emissive: heartColor,
    // Keep the faceted 3D heart while letting emissive light dominate the
    // small diffuse component. This prevents face-to-face brightness jumps.
    emissiveIntensity: isHero ? (isDark ? 2.1 : 1.7) : (isDark ? .9 : .65),
    roughness: .78,
    metalness: .015,
    flatShading: true,
    transparent: true,
    opacity: isHero ? .78 : (isDark ? .62 : .7),
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
  const heart = new THREE.Mesh(new THREE.IcosahedronGeometry(heartRadius, isHero ? 2 : 1), heartMaterial);
  heart.scale.set(shape[0] * .94, shape[1] * .94, shape[2] * .94);
  heart.name = 'memory-planet-textured-surface';
  if (!isHero) heart.renderOrder = 9.1;
  planet.add(heart);

  // A single batched veil of tiny pappus crowns closes the dark gaps between the
  // line-built seeds. It keeps each category recognisably fluffy when the camera
  // flies close without multiplying draw calls or collapsing to a solid sphere.
  if (!isHero) {
    const veilPositions: THREE.Vector3[] = [];
    const veilCount = compact ? 1400 : 1900;
    for (let index = 0; index < veilCount; index += 1) {
      const normal = direction(index + seedSalt * 3, 2381 + variant * 17);
      // Most crowns sit on a thick outer shell. Keeping only a small inner
      // population prevents the category from collapsing into a dusty fog.
      const inner = index % 7 === 0;
      const radius = (inner
        ? .25 + Math.pow(hash(index + seedSalt, 2383), 1.18) * .31
        : .59 + Math.pow(hash(index + seedSalt, 2383), .68) * .2) * radiusScale;
      veilPositions.push(new THREE.Vector3(
        normal.x * shape[0] * radius,
        normal.y * shape[1] * radius,
        normal.z * shape[2] * radius,
      ));
    }
    const veilGeometry = new THREE.BufferGeometry().setFromPoints(veilPositions);
    const categoryBodyColor = isDark
      ? new THREE.Color(localPalette.fluff)
      : new THREE.Color(surfaceColor).lerp(new THREE.Color(0xffffff), .12);
    const categoryTuftColor = isDark
      ? new THREE.Color(localPalette.fluff).lerp(new THREE.Color(0xffffff), .25)
      : new THREE.Color(surfaceColor).lerp(new THREE.Color(0xffffff), .46);
    const undercoat = new THREE.Points(
      veilGeometry,
      new THREE.PointsMaterial({
        color: categoryBodyColor,
        map: softTuftTexture,
        alphaMap: softTuftTexture,
        size: (compact ? .085 : .105) * radiusScale,
        sizeAttenuation: true,
        transparent: true,
        opacity: isDark ? .015 : .02,
        blending: THREE.NormalBlending,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    undercoat.name = 'memory-planet-category-soft-tuft-undercoat';
    undercoat.renderOrder = 1;
    planet.add(undercoat);
    const veil = new THREE.Points(
      veilGeometry,
      new THREE.PointsMaterial({
        color: categoryTuftColor,
        map: pappusTexture,
        alphaMap: pappusTexture,
        size: (compact ? .11 : .14) * radiusScale,
        sizeAttenuation: true,
        transparent: true,
        opacity: isDark ? .025 : .045,
        blending: THREE.NormalBlending,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    veil.name = 'memory-planet-continuous-pappus-veil';
    veil.renderOrder = 2;
    planet.add(veil);

    // A second, smaller pappus field occupies the whole interior, matching the
    // hero's dense volume instead of leaving a hollow shell behind the fringe.
    const innerFluffPositions: THREE.Vector3[] = [];
    const innerFluffCount = compact ? 1000 : 1400;
    for (let index = 0; index < innerFluffCount; index += 1) {
      const normal = direction(index + seedSalt * 7, 2851 + variant * 29);
      const radius = (.045 + Math.pow(hash(index + seedSalt, 2857), .78) * .57) * radiusScale;
      innerFluffPositions.push(new THREE.Vector3(
        normal.x * shape[0] * radius,
        normal.y * shape[1] * radius,
        normal.z * shape[2] * radius,
      ));
    }
    const innerFluff = new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(innerFluffPositions),
      new THREE.PointsMaterial({
        color: categoryTuftColor,
        map: pappusTexture,
        alphaMap: pappusTexture,
        size: (compact ? .075 : .1) * radiusScale,
        sizeAttenuation: true,
        transparent: true,
        opacity: (isDark ? .025 : .04) * categoryInnerLight,
        blending: THREE.NormalBlending,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    innerFluff.name = 'memory-planet-category-dense-inner-pappus-volume';
    innerFluff.renderOrder = 1.5;
    planet.add(innerFluff);

    const categoryHeartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: new THREE.Color(surfaceColor).lerp(new THREE.Color(0xffffff), isDark ? .74 : .84),
      transparent: true,
      opacity: isDark ? .26 : .4,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    categoryHeartGlow.scale.setScalar(1.1 * radiusScale);
    categoryHeartGlow.renderOrder = 9;
    categoryHeartGlow.name = 'memory-planet-category-luminous-heart';
    planet.add(categoryHeartGlow);
  }

  if (isHero) {
    const heartGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: isDark ? 0xffffff : 0xfffdf5,
      transparent: true,
      opacity: isDark ? .3 : .66,
      blending: THREE.AdditiveBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    heartGlow.scale.setScalar(1.58 * radiusScale);
    heartGlow.name = 'memory-planet-hero-luminous-heart';
    heartGlow.renderOrder = 9;
    planet.add(heartGlow);
    const aura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: isDark ? 0xdce5ff : 0xfffaec,
      transparent: true,
      opacity: isDark ? .065 : .16,
      blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
    }));
    aura.scale.setScalar(2.02 * radiusScale);
    aura.name = 'memory-planet-hero-soft-aura';
    aura.renderOrder = 8;
    planet.add(aura);
  } else {
    const planetaryAura = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glow,
      color: localPalette.halo,
      transparent: true,
      opacity: isDark ? .055 : .075,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    }));
    planetaryAura.scale.setScalar(1.82 * radiusScale);
    planetaryAura.name = 'memory-planet-category-nebula-aura';
    planet.add(planetaryAura);
  }

  if (isHero || variant === 1 || variant === 3 || variant === 4) {
    const ringGroup = new THREE.Group();
    const ringTilt = isHero ? 1.08 : .9 + variant * .045;
    const laneCount = isHero ? 1 : variant === 3 ? 3 : variant === 4 ? 4 : 2;
    const orbitColor = isHero ? (isDark ? 0xffffff : 0xfdfdf8) : localPalette.halo;
    const heroOrbitColors = (isDark
      ? [0xeaf1ff, 0x9fc2ef, 0xc5ade8, 0xf0d7ae, 0x89ccd1]
      : [0xc9ecff, 0xbdebf2, 0xdecffc, 0xffe4bf, 0xc5f1e7]);
    const ringBackPositions: number[] = [];
    const ringBackColors: number[] = [];
    const ringFrontPositions: number[] = [];
    const ringFrontColors: number[] = [];
    for (let lane = 0; lane < laneCount; lane += 1) {
      const ringRadius = (isHero ? 1.46 + lane * .064 : 1.18 + lane * .095) * radiusScale;
      const steps = isHero ? (compact ? 112 : 164) : (compact ? 74 : 108);
      const laneColor = new THREE.Color(isHero ? heroOrbitColors[lane % heroOrbitColors.length] : orbitColor);
      for (let step = 0; step < steps; step += 1) {
        const angle = step / steps * TAU;
        const nextAngle = (step + 1) / steps * TAU;
        const fragmentSignal = hash(step + lane * 211 + seedSalt, 1319);
        if (!isHero && fragmentSignal < .085 && step % 13 < 2) continue;
        const wobble = (hash(step + lane * 97 + seedSalt, 1321) - .5) * (isHero ? .012 : .008) * radiusScale;
        const nextWobble = (hash(step + 1 + lane * 97 + seedSalt, 1321) - .5) * (isHero ? .012 : .008) * radiusScale;
        const positions = Math.sin((angle + nextAngle) * .5) < 0 ? ringFrontPositions : ringBackPositions;
        const colors = positions === ringFrontPositions ? ringFrontColors : ringBackColors;
        positions.push(
          Math.cos(angle) * (ringRadius + wobble), Math.sin(angle) * (ringRadius + wobble), (lane - laneCount / 2) * .0012 * radiusScale,
          Math.cos(nextAngle) * (ringRadius + nextWobble), Math.sin(nextAngle) * (ringRadius + nextWobble), (lane - laneCount / 2) * .0012 * radiusScale,
        );
        const lightness = .82 + hash(step + lane * 83 + seedSalt, 1327) * .18;
        colors.push(
          laneColor.r * lightness, laneColor.g * lightness, laneColor.b * lightness,
          laneColor.r * lightness, laneColor.g * lightness, laneColor.b * lightness,
        );
      }
    }
    const addBatchedRing = (positions: number[], colors: number[], front: boolean) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const arcs = new THREE.LineSegments(
        geometry,
        new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: isHero
            ? (isDark ? .25 : .22)
            : (isDark ? .34 : .27),
          blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      arcs.name = 'memory-planet-orbital-ring-' + (front ? 'front' : 'back') + '-batched';
      arcs.renderOrder = isHero ? (front ? 5 : 3) : (front ? 5 : -2);
      ringGroup.add(arcs);
    };
    if (!isHero) {
      addBatchedRing([...ringBackPositions, ...ringFrontPositions], [...ringBackColors, ...ringFrontColors], true);
    }
    if (isHero) {
      // One actual full-circle annulus avoids the dark/light splice left by
      // separately rendered front and back half meshes.
      const addWhiteHalo = () => {
        const inner = 1.93 * radiusScale;
        const outer = 2.3 * radiusScale;
        const halo = new THREE.Mesh(
          new THREE.RingGeometry(inner, outer, compact ? 128 : 192, 3, 0, TAU),
          new THREE.ShaderMaterial({
            transparent: true,
            side: THREE.DoubleSide,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
            blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
            uniforms: {
              uInner: { value: inner },
              uOuter: { value: outer },
              uOpacity: { value: isDark ? .16 : .2 },
            },
            vertexShader: `
              varying vec3 vPosition;
              void main() {
                vPosition = position;
                gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
              }
            `,
            fragmentShader: `
              precision mediump float;
              uniform float uInner;
              uniform float uOuter;
              uniform float uOpacity;
              varying vec3 vPosition;
              void main() {
                float radius = length(vPosition.xy);
                float width = max(.001, uOuter - uInner);
                float alpha = smoothstep(uInner, uInner + width * .34, radius)
                  * (1.0 - smoothstep(uOuter - width * .34, uOuter, radius));
                gl_FragColor = vec4(1.0, 1.0, 1.0, alpha * uOpacity);
              }
            `,
          }),
        );
        halo.name = 'memory-planet-hero-orbital-white-halo';
        halo.renderOrder = 5.8;
        ringGroup.add(halo);
      };
      addWhiteHalo();
      const addWhiteOrbitLine = () => {
        const radius = 2.12 * radiusScale;
        const segments = compact ? 192 : 288;
        const points = Array.from({ length: segments }, (_, index) => {
          const angle = index / segments * TAU;
          return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0);
        });
        const line = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: isDark ? .23 : .29,
            blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
            depthTest: false,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        line.name = 'memory-planet-hero-single-white-orbit-line';
        line.renderOrder = 6.2;
        ringGroup.add(line);
      };
      addWhiteOrbitLine();
      const dustBack: THREE.Vector3[] = [];
      const dustFront: THREE.Vector3[] = [];
      const dustColorsBack: number[] = [];
      const dustColorsFront: number[] = [];
      const dustCount = compact ? 96 : 144;
      for (let index = 0; index < dustCount; index += 1) {
        const angle = (index + (hash(index + seedSalt, 1321) - .5) * .45) / dustCount * TAU;
        const radialBias = (hash(index + seedSalt, 1331) - .5) * 2;
        const radius = (2.12 + radialBias * .035) * radiusScale;
        const point = new THREE.Vector3(
          Math.cos(angle) * radius,
          Math.sin(angle) * radius,
          (hash(index + seedSalt, 1337) - .5) * .045 * radiusScale,
        );
        const front = Math.sin(angle) < 0;
        (front ? dustFront : dustBack).push(point);
        const color = new THREE.Color(0xffffff);
        const lightness = .84 + hash(index + seedSalt, 1343) * .16;
        (front ? dustColorsFront : dustColorsBack).push(color.r * lightness, color.g * lightness, color.b * lightness);
      }
      const addDust = (points: THREE.Vector3[], colors: number[], front: boolean) => {
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        const dust = new THREE.Points(
          geometry,
          new THREE.PointsMaterial({
            map: glow,
            alphaMap: glow,
            vertexColors: true,
            size: (compact ? .058 : .072) * radiusScale * (isDark ? .58 : 1),
            sizeAttenuation: true,
            transparent: true,
            opacity: isDark ? .11 : .2,
            blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
            depthWrite: false,
            toneMapped: false,
          }),
        );
        dust.name = 'memory-planet-hero-orbital-seed-dust-' + (front ? 'front' : 'back');
        dust.renderOrder = front ? 6 : -2;
        ringGroup.add(dust);
      };
      addDust([...dustBack, ...dustFront], [...dustColorsBack, ...dustColorsFront], true);

      [1.08, 4.55].forEach((angle, index) => {
        const radius = (index ? 2.02 : 1.72) * radiusScale;
        const moonlet = new THREE.Mesh(
          new THREE.IcosahedronGeometry((index ? .018 : .026) * radiusScale, 1),
          new THREE.MeshBasicMaterial({ color: index ? localPalette.fiber : orbitColor, transparent: true, opacity: isDark ? .78 : .62, depthWrite: false, toneMapped: false }),
        );
        moonlet.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, .014 * radiusScale);
        moonlet.name = 'memory-planet-hero-orbital-moonlet-' + (index + 1);
        ringGroup.add(moonlet);
      });
    }
    ringGroup.rotation.set(ringTilt, isHero ? -.05 : .18, isHero ? -.22 : -.22 + variant * .06, isHero ? 'ZYX' : 'XYZ');
    ringGroup.name = isHero ? 'memory-planet-hero-orbital-ring' : 'memory-planet-orbital-ring';
    planet.add(ringGroup);
  }

  const crownHairs = crown.getObjectByName('memory-planet-outer-local-pappus-hairs') as THREE.LineSegments;
  crownHairs.geometry.computeBoundingSphere();
  planet.userData.crownRadius = crownHairs.geometry.boundingSphere!.radius;
  void softTuftTexture;
  return planet;
}

function createPappusGeometry(seedIndex: number, compact: boolean): { hairs: THREE.BufferGeometry; barbs: THREE.BufferGeometry; lights: THREE.BufferGeometry; softness: THREE.BufferGeometry; wisps: THREE.BufferGeometry } {
  const hairPositions: number[] = [];
  const barbPositions: number[] = [];
  const lightPositions: number[] = [0, .36, 0];
  const softPositions: number[] = [];
  const wispPositions: number[] = [];
  const wispUvs: number[] = [];
  const count = compact ? 176 : 256;
  const hub = new THREE.Vector3((hash(seedIndex, 29) - .5) * .012, .36, (hash(seedIndex, 31) - .5) * .012);
  for (let hair = 0; hair < count; hair += 1) {
    const angle = hair / count * TAU + (hash(seedIndex * 101 + hair, 37) - .5) * .06;
    const radius = .28 + hash(seedIndex * 103 + hair, 41) * .18;
    const tipY = .41 + hash(seedIndex * 107 + hair, 43) * .13 + Math.sin(angle * 2 + seedIndex) * .065;
    const bend = .035 + (hash(seedIndex * 109 + hair, 47) - .5) * .13;
    const radial = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const tangent = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle));
    const tip = hub.clone().addScaledVector(radial, radius).addScaledVector(tangent, bend).setY(tipY);
    const a = hub.clone().addScaledVector(radial, radius * .28).addScaledVector(tangent, -bend * .48).setY(.37 + (tipY - .37) * .25);
    const b = hub.clone().addScaledVector(radial, radius * .7).addScaledVector(tangent, bend * .34).setY(.39 + (tipY - .39) * .68);
    const curve = new THREE.CubicBezierCurve3(hub, a, b, tip);
    const points = curve.getPoints(compact ? 7 : 10);
    for (let point = 1; point < points.length; point += 1) hairPositions.push(points[point - 1].x, points[point - 1].y, points[point - 1].z, points[point].x, points[point].y, points[point].z);
    // Tapered, softly textured ribbons give each silk its own translucent
    // volume. Their edges disappear gradually instead of drawing hard forks.
    for (let step = 1; step < points.length; step += 1) {
      const t0 = (step - 1) / (points.length - 1);
      const t1 = step / (points.length - 1);
      const width0 = .002 + Math.sin(t0 * Math.PI) * .01;
      const width1 = .002 + Math.sin(t1 * Math.PI) * .01;
      const a0 = points[step - 1].clone().addScaledVector(tangent, -width0);
      const a1 = points[step - 1].clone().addScaledVector(tangent, width0);
      const b0 = points[step].clone().addScaledVector(tangent, -width1);
      const b1 = points[step].clone().addScaledVector(tangent, width1);
      for (const vertex of [a0, a1, b0, a1, b1, b0]) wispPositions.push(vertex.x, vertex.y, vertex.z);
      wispUvs.push(0, t0, 1, t0, 0, t1, 1, t0, 1, t1, 0, t1);
    }
    const glowA = curve.getPoint(.56);
    const glowB = curve.getPoint(.82);
    lightPositions.push(glowA.x, glowA.y, glowA.z, glowB.x, glowB.y, glowB.z, tip.x, tip.y, tip.z);
    for (let barb = 0; barb < (compact ? 6 : 9); barb += 1) {
      const t = .26 + barb * (.68 / Math.max(1, (compact ? 6 : 9) - 1));
      const start = curve.getPointAt(t);
      // Fine parallel silks float beside the main hair. They do not branch
      // from it as angular teeth; several soft samples make a feathered edge.
      const side = tangent.clone().multiplyScalar(barb % 2 ? -1 : 1);
      const offset = .003 + hash(seedIndex * 211 + hair * 7 + barb, 53) * .008;
      const end = curve.getPoint(Math.min(.99, t + .1)).addScaledVector(side, offset * .55);
      const silkStart = start.clone().addScaledVector(side, offset);
      const silkMid = silkStart.clone().lerp(end, .5).addScaledVector(side, offset * .3);
      silkMid.y += .003;
      barbPositions.push(silkStart.x, silkStart.y, silkStart.z, silkMid.x, silkMid.y, silkMid.z,
        silkMid.x, silkMid.y, silkMid.z, end.x, end.y, end.z);
      for (const sample of [silkStart, silkMid, end]) {
        softPositions.push(sample.x, sample.y + (hash(hair * 31 + barb, 57) - .5) * .012, sample.z);
      }
    }
  }
  const hairs = new THREE.BufferGeometry(); hairs.setAttribute('position', new THREE.Float32BufferAttribute(hairPositions, 3));
  const barbs = new THREE.BufferGeometry(); barbs.setAttribute('position', new THREE.Float32BufferAttribute(barbPositions, 3));
  const lights = new THREE.BufferGeometry(); lights.setAttribute('position', new THREE.Float32BufferAttribute(lightPositions, 3));
  const softness = new THREE.BufferGeometry(); softness.setAttribute('position', new THREE.Float32BufferAttribute(softPositions, 3));
  const wisps = new THREE.BufferGeometry();
  wisps.setAttribute('position', new THREE.Float32BufferAttribute(wispPositions, 3));
  wisps.setAttribute('uv', new THREE.Float32BufferAttribute(wispUvs, 2));
  return { hairs, barbs, lights, softness, wisps };
}

function softSeedSilks(geometry: THREE.BufferGeometry, texture: THREE.Texture, color: THREE.Color) {
  const silks = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    // Keep the source planet's hue in the translucent canopy.  A near-white
    // mix made pink and apricot satellites read as unrelated grey seeds.
    color: color.clone().lerp(new THREE.Color(0xffffff), .58), map: texture,
    transparent: true, opacity: .5, side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
  }));
  silks.name = 'memory-seed-translucent-silken-canopy';
  return silks;
}

function softSeedVeil(geometry: THREE.BufferGeometry, texture: THREE.Texture, color: THREE.Color, compact: boolean) {
  const baseSize = compact ? .065 : .075;
  const veil = new THREE.Points(geometry, new THREE.PointsMaterial({
    color: color.clone().lerp(new THREE.Color(0xffffff), .62), map: texture, alphaMap: texture,
    size: baseSize, transparent: true, opacity: .28, depthWrite: false, blending: THREE.NormalBlending, toneMapped: false,
  }));
  const worldScale = new THREE.Vector3();
  veil.onBeforeRender = () => { veil.getWorldScale(worldScale); veil.material.size = baseSize * Math.max(worldScale.x, worldScale.y, worldScale.z); };
  veil.name = 'memory-seed-soft-volumetric-fleece';
  return veil;
}

/** 每个真实数据节点本身也是一枚有弯曲伞毛和微绒的3DFall。 */
export function createDatumPappus(seedIndex: number, compact: boolean, texture: THREE.Texture, color: THREE.Color): { group: THREE.Group; hit: THREE.Mesh } {
  const group = new THREE.Group();
  const geometry = createPappusGeometry(seedIndex, compact);
  const hairs = new THREE.LineSegments(geometry.hairs, lineMaterial(color.clone().lerp(new THREE.Color(0xffffff), .28).getHex(), compact ? .2 : .24));
  hairs.material.toneMapped = false;
  hairs.name = 'memory-seed-fine-pappus-hairs';
  const barbs = new THREE.LineSegments(geometry.barbs, new THREE.LineBasicMaterial({ color: color.clone().lerp(new THREE.Color(0xffffff), .24), transparent: true, opacity: .16, blending: THREE.NormalBlending, depthWrite: false, toneMapped: false }));
  barbs.name = 'memory-seed-pappus-barbs';
  const lights = new THREE.Points(geometry.lights, new THREE.PointsMaterial({ color, map: texture, alphaMap: texture, size: compact ? .015 : .02, transparent: true, opacity: .16, blending: THREE.NormalBlending, depthWrite: false }));
  lights.name = 'memory-seed-pappus-tips';
  const acheneColor = color.clone().lerp(new THREE.Color(0xb69b70), .34);
  const achene = new THREE.Mesh(createAcheneGeometry(), new THREE.MeshStandardMaterial({ color: acheneColor, roughness: .9, emissive: acheneColor, emissiveIntensity: .08 }));
  achene.name = 'memory-seed-achene';
  const beakCurve = new THREE.CubicBezierCurve3(
    new THREE.Vector3(0, -.035, 0),
    new THREE.Vector3(.012, .08, .003),
    new THREE.Vector3(.018, .24, .004),
    new THREE.Vector3((hash(seedIndex, 29) - .5) * .012, .36, (hash(seedIndex, 31) - .5) * .012),
  );
  const beak = new THREE.Mesh(new THREE.TubeGeometry(beakCurve, 18, .0028, 5, false), new THREE.MeshStandardMaterial({ color: acheneColor.clone().lerp(color, .55), roughness: .82, transparent: true, opacity: .75 }));
  beak.name = 'memory-seed-beak';
  const hit = new THREE.Mesh(new THREE.SphereGeometry(.78, 12, 10), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
  hit.position.y = .16;
  group.add(achene, beak, hairs, barbs, lights, softSeedVeil(geometry.softness, texture, color, compact), softSeedSilks(geometry.wisps, texture, color), hit);
  group.name = 'complete-memory-starlight-seed';
  return { group, hit };
}

function createAcheneGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.LatheGeometry([
    new THREE.Vector2(0, -.175), new THREE.Vector2(.012, -.166),
    new THREE.Vector2(.023, -.146), new THREE.Vector2(.026, -.12),
    new THREE.Vector2(.018, -.088), new THREE.Vector2(.008, -.06), new THREE.Vector2(0, -.035),
  ], 14);
  geometry.scale(.85, 1, .68);
  return geometry;
}

/** 精致飞种：瘦果、弯曲喙、46–64根伞毛、微绒与低亮辉光。 */
export function createFlyingSeeds(count: number, compact: boolean, texture: THREE.Texture, palette: GlobePalette, seedSalt = 0): FlyingGlobeSeed[] {
  const seeds: FlyingGlobeSeed[] = [];
  for (let index = 0; index < count; index += 1) {
    const seedIndex = index + seedSalt;
    const group = new THREE.Group();
    const achene = new THREE.Mesh(createAcheneGeometry(), new THREE.MeshStandardMaterial({ color: palette.achene, roughness: .88, emissive: palette.achene, emissiveIntensity: .12 }));
    group.add(achene);
    const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(0, -.035, 0), new THREE.Vector3(.012, .08, .003), new THREE.Vector3(.018, .24, .004), new THREE.Vector3((hash(seedIndex, 29) - .5) * .012, .36, (hash(seedIndex, 31) - .5) * .012));
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 18, .0028, 5, false), new THREE.MeshStandardMaterial({ color: palette.beak, roughness: .82, transparent: true, opacity: .68 })));
    const geometry = createPappusGeometry(seedIndex, compact);
    const flyingHairs = new THREE.LineSegments(geometry.hairs, lineMaterial(new THREE.Color(palette.fiber).lerp(new THREE.Color(0xffffff), .62).getHex(), compact ? .2 : .24));
    flyingHairs.material.toneMapped = false;
    flyingHairs.name = 'flying-seed-fine-pappus';
    group.add(flyingHairs);
    group.add(new THREE.LineSegments(geometry.barbs, lineMaterial(palette.barb, .09)));
    group.add(new THREE.Points(geometry.lights, new THREE.PointsMaterial({ color: palette.fluff, map: texture, alphaMap: texture, size: compact ? .015 : .02, transparent: true, opacity: .14, blending: THREE.NormalBlending, depthWrite: false })));
    group.add(softSeedVeil(geometry.softness, texture, new THREE.Color(palette.fluff), compact));
    group.add(softSeedSilks(geometry.wisps, texture, new THREE.Color(palette.fluff)));
    const lane = hash(seedIndex, 59);
    const base = new THREE.Vector3(-3.3 + lane * 6.6, -1.7 + hash(seedIndex, 61) * 4.6, -1.8 + hash(seedIndex, 79) * 3.6);
    group.position.copy(base);
    group.rotation.set(hash(seedIndex, 83) * .46, hash(seedIndex, 89) * TAU, (hash(seedIndex, 97) - .5) * .42);
    group.scale.setScalar(compact ? .42 + hash(seedIndex, 67) * .18 : .55 + hash(seedIndex, 67) * .26);
    seeds.push({ group, phase: hash(seedIndex, 71) * TAU, speed: .18 + hash(seedIndex, 73) * .22, lane, base });
  }
  return seeds;
}

export function disposeObject3D(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((object) => {
    const renderable = object as THREE.Mesh | THREE.Line | THREE.Points | THREE.Sprite;
    if ('geometry' in renderable && renderable.geometry) geometries.add(renderable.geometry as THREE.BufferGeometry);
    const material = renderable.material;
    if (Array.isArray(material)) material.forEach((entry) => materials.add(entry));
    else if (material) materials.add(material);
  });
  geometries.forEach((geometry) => geometry.dispose());
  materials.forEach((material) => material.dispose());
}
