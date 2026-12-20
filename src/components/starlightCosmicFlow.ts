import * as THREE from 'three';

/** A coherent spiral current, a far star field, and a sparse near light layer.
 * Animation stays on the GPU: no per-frame particle buffers or extra models.
 */
export function createCosmicFlow(tones: THREE.Color[], isDark: boolean, compact: boolean) {
  const group = new THREE.Group();
  group.name = 'starlight-living-spiral-starfield';
  const materials: THREE.ShaderMaterial[] = [];
  // Two broad, flowing light currents carry fine continuous filaments. Their
  // low contrast gives the sky depth without turning it into fuzzy white dots.
  const currentMaterial = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, depthTest: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 }, uFocus: { value: 1 }, uPixelRatio: { value: 1 },
      uDistance: { value: 12 }, uAspect: { value: 1 }, uTanHalf: { value: .36 },
      uToneA: { value: tones[0] }, uToneB: { value: tones[1] || tones[0] },
      uStrength: { value: isDark ? .14 : .11 },
    },
    vertexShader: `varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy * 2., .999, 1.); }`,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uTime, uFocus, uStrength;
      uniform vec3 uToneA, uToneB;
      void main() {
        float x = vUv.x;
        float edge = smoothstep(0., .16, x) * smoothstep(0., .16, 1.-x);
        float light = 0.;
        for (int i=0; i<2; i++) {
          float band = float(i);
          float path = .22 + band * .53 + .11 * sin(x*4.1 + band*2.4 + uTime*.045);
          float d = vUv.y - path;
          light += exp(-d*d*480.) * .2;
          for (int j=0; j<7; j++) {
            float strand = float(j);
            float offset = (strand-3.)*.009 + .008*sin(x*9.+strand*.6+uTime*.07);
            float q = d-offset;
            light += exp(-q*q*250000.) * (.1 + .08*sin(x*8.+strand+uTime*.19));
          }
        }
        vec3 tone = mix(uToneA, uToneB, smoothstep(.1,.9,vUv.y));
        gl_FragColor = vec4(tone, light * edge * uStrength * (.65+.35*uFocus));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const currents = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), currentMaterial);
  currents.name = 'starlight-flowing-silk-light-currents';
  currents.frustumCulled = false;
  currents.renderOrder = -20;
  group.add(currents);
  materials.push(currentMaterial);
  const random = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  for (let layer = 0; layer < 3; layer += 1) {
    const count = (isDark
      ? [compact ? 560 : 840, compact ? 380 : 580, compact ? 12 : 18]
      : [compact ? 3200 : 5200, compact ? 1400 : 2400, compact ? 40 : 64])[layer];
    const position = new Float32Array(count * 3);
    const color = new Float32Array(count * 3);
    const motion = new Float32Array(count * 4);
    for (let i = 0; i < count; i += 1) {
      const key = i + layer * 7001;
      const r = 1.8 + Math.pow(random(key + 1), .68) * 10;
      const theta = r * .55 + (i % 2) * Math.PI + (random(key + 2) - .5) * (.18 + r * .026);
      position.set(layer === 0
        ? [Math.cos(theta) * r, Math.sin(theta) * r, -8.5 + (random(key + 3) - .5) * .65]
        : [(random(key + 1) - .5) * 32, (random(key + 2) - .5) * 24, layer === 1 ? -15 - random(key + 3) * 18 : -3 - random(key + 3) * 4], i * 3);
      const tone = tones[i % tones.length].clone().lerp(new THREE.Color(0xffffff), isDark ? .62 : .48);
      tone.toArray(color, i * 3);
      motion.set([random(key + 4) * Math.PI * 2, .7 + random(key + 5), random(key + 6), layer], i * 4);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geometry.setAttribute('aMotion', new THREE.BufferAttribute(motion, 4));
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFocus: { value: 1 }, uPixelRatio: { value: 1 }, uNight: { value: isDark ? 1 : 0 }, uDistance: { value: 12 }, uAspect: { value: 1 }, uTanHalf: { value: Math.tan(Math.PI / 9) } },
      transparent: true, depthWrite: false, depthTest: true,
      blending: isDark ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexColors: true,
      vertexShader: `
        attribute vec4 aMotion;
        uniform float uTime, uPixelRatio, uDistance, uAspect, uTanHalf;
        varying vec3 vTone;
        varying float vLight, vLayer;
        void main() {
          vec3 p = position;
          float phase = aMotion.x;
          float speed = aMotion.y;
          vLayer = aMotion.w;
          if (vLayer < .5) {
            float a = uTime * (.009 + speed * .003);
            p.xy = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xy;
            p.y *= .48;
            p.xy = mat2(.866, .5, -.5, .866) * p.xy;
            p.x -= 1.2; p.y += 1.1;
            p.z += sin(uTime * .14 + phase) * .12;
          } else {
            p.x += sin(uTime * (.05 + speed * .035) + phase) * (vLayer > 1.5 ? .8 : .22);
            p.y += cos(uTime * .08 + phase) * (vLayer > 1.5 ? .42 : .15);
          }
          // Fit the far sky to the lens instead of bunching all decorations in
          // the middle of a tall mobile view. Depth still controls parallax.
          float depth = uDistance - p.z;
          vec2 sky = p.xy / vec2(13., 10.);
          // The spiral is one inclined disc. Fit it uniformly to the short
          // edge; stretching it to a portrait viewport turns it upright.
          if (vLayer < .5) {
            float span = min(uAspect, 1.);
            sky = p.xy / 10.5 * vec2(span / uAspect, span);
          }
          vec2 parallax = vec2(viewMatrix[3][0], viewMatrix[3][1]) * .035;
          vec4 mv = vec4(sky * depth * uTanHalf * vec2(uAspect, 1.) + parallax, -depth, 1.);
          gl_Position = projectionMatrix * mv;
          float size = vLayer > 1.5 ? 5.5 : (aMotion.z > .975 ? 4.8 : 1.4 + aMotion.z * 1.3);
          gl_PointSize = size * uPixelRatio * clamp(18. / depth, .78, 1.15);
          vLight = (.48 + .52 * pow(.5 + .5 * sin(uTime * (.45 + speed * .3) + phase), 2.)) * (.45 + aMotion.z * .55);
          vTone = color;
        }`,
      fragmentShader: `
        uniform float uFocus, uNight;
        varying vec3 vTone;
        varying float vLight, vLayer;
        void main() {
          vec2 uv = (gl_PointCoord - .5) * 2.;
          float d = length(uv);
          // Near particles use a tight sparkle profile. The broad radial glow
          // is reserved for the distant spiral; using it here made the reading
          // view look like a field of fuzzy white mildew spots.
          float halo = vLayer > 1.5
            ? exp(-d * d * 13.) * (1. - smoothstep(.68, 1., d))
            : exp(-d * d * 4.5) * (1. - smoothstep(.55, 1., d));
          float core = exp(-d * d * (vLayer > 1.5 ? 48. : 28.));
          float strength = vLayer > 1.5 ? .14 : (vLayer < .5 ? .78 : .48);
          float alpha = (halo * .68 + core * .32) * vLight * strength * uFocus;
          if (vLayer < .5) alpha *= mix(1., .46, uNight);
          vec3 tint = mix(vTone * .75, vTone, uNight);
          gl_FragColor = vec4(tint, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    const points = new THREE.Points(geometry, material);
    points.name = ['starlight-flowing-spiral', 'starlight-twinkling-distant-stars', 'starlight-floating-near-light'][layer];
    points.frustumCulled = false;
    group.add(points); materials.push(material);
  }
  // Six tapered rays surround a solid core, including the depth axis. A star
  // keeps its volume when turned sideways instead of collapsing into a strip.
  const facets: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    const a = (axis + 1) % 3;
    const b = (axis + 2) % 3;
    for (const sign of [-1, 1]) {
      const tip = [0, 0, 0]; tip[axis] = sign * [1, 1.2, .9][axis];
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => {
        const point = [0, 0, 0]; point[axis] = sign * .28; point[a] = u * .28; point[b] = v * .28; return point;
      });
      for (let face = 0; face < 4; face++) {
        const edgeA = corners[face]; const edgeB = corners[(face + 1) % 4];
        facets.push(...tip, ...(sign > 0 ? edgeA : edgeB), ...(sign > 0 ? edgeB : edgeA));
      }
    }
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(facets, 3));
  starGeometry.computeVertexNormals();
  const starMaterial = new THREE.MeshStandardMaterial({ color: 0xf0f4ff, emissive: isDark ? 0x9baaca : 0x97aac0, emissiveIntensity: .25, roughness: .3, metalness: .38, transparent: true, opacity: .82, depthWrite: false });
  const starCount = compact ? 6 : 9;
  const dimensionalStars = new THREE.InstancedMesh(starGeometry, starMaterial, starCount);
  dimensionalStars.name = 'starlight-dimensional-twinkling-stars';
  dimensionalStars.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  dimensionalStars.frustumCulled = false;
  const transform = new THREE.Object3D();
  const tint = new THREE.Color();
  const white = new THREE.Color(0xffffff);
  for (let i = 0; i < starCount; i++) dimensionalStars.setColorAt(i, white);
  group.add(dimensionalStars);
  let referenceDistance = 0;
  return { group, update(time: number, reading: boolean, pixelRatio: number, cameraDistance = 12, aspect = 1, fov = 40) {
    if (!referenceDistance) referenceDistance = cameraDistance;
    for (const material of materials) {
      material.uniforms.uTime.value = time;
      material.uniforms.uFocus.value = reading ? .36 : 1;
      material.uniforms.uPixelRatio.value = pixelRatio;
      material.uniforms.uDistance.value = cameraDistance;
      material.uniforms.uAspect.value = aspect;
      material.uniforms.uTanHalf.value = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    }
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(fov / 2));
    for (let i = 0; i < starCount; i++) {
      const phase = i * 2.39996;
      const z = -4 - random(i + 810) * 8;
      const depth = referenceDistance - z;
      const x = (i % 2 ? 1 : -1) * (.59 + random(i + 820) * .22);
      const y = -.79 + i / (starCount - 1) * 1.58;
      transform.position.set((x + Math.sin(time * .12 + phase) * .025) * depth * tanHalf * aspect, (y + Math.cos(time * .09 + phase) * .018) * depth * tanHalf, z);
      transform.rotation.set(.35 + Math.sin(time * .23 + phase) * .48, phase + time * (.12 + i * .011), -.25 + Math.sin(time * .08 + phase) * .22);
      const breath = .88 + Math.sin(time * (.7 + i * .03) + phase) * .12;
      transform.scale.setScalar(depth * tanHalf * (compact ? .0144 : .0122) * (1 + i % 3 * .12) * breath);
      transform.updateMatrix();
      dimensionalStars.setMatrixAt(i, transform.matrix);
      tint.copy(tones[i % tones.length]).lerp(white, .72).multiplyScalar(.66 + breath * .34);
      dimensionalStars.setColorAt(i, tint);
    }
    dimensionalStars.instanceMatrix.needsUpdate = true;
    if (dimensionalStars.instanceColor) dimensionalStars.instanceColor.needsUpdate = true;
    starMaterial.opacity = reading ? .23 : .82;
    starMaterial.emissiveIntensity = .22 + (.5 + Math.sin(time * .6) * .5) * .24;
  } };
}
