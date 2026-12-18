import * as THREE from 'three';

const TAU = Math.PI * 2;
const DISK_ROLL = 0.17;

const coreOcclusion = /* glsl */ `
float beyondHorizon(vec3 eye, vec3 point, vec3 origin) {
  vec3 ray = point - eye;
  float distanceToPoint = length(ray);
  ray /= max(distanceToPoint, 0.001);
  vec3 toOrigin = origin - eye;
  float approach = dot(toOrigin, ray);
  float closest = length(toOrigin - ray * approach);
  return (1.0 - smoothstep(1.49, 1.58, closest))
    * step(0.0, approach) * smoothstep(approach - 0.7, approach + 0.2, distanceToPoint);
}
`;

const finishColor = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

function randomSource(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, 1 | state);
    value ^= value + Math.imul(value ^ value >>> 7, 61 | value);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function glints(geometry, material, renderOrder) {
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = renderOrder;
  points.onBeforeRender = (renderer) => {
    material.uniforms.uPixelRatio.value = renderer.getPixelRatio();
  };
  return points;
}

function createStars(uniforms, random) {
  const count = 9600;
  const positions = new Float32Array(count * 3);
  const parameters = new Float32Array(count * 3);
  const bandAxis = new THREE.Vector3(0.44, 0.89, -0.13).normalize();
  const direction = new THREE.Vector3();

  for (let index = 0; index < count; index++) {
    const height = random() * 2 - 1;
    const azimuth = random() * TAU;
    const radial = Math.sqrt(1 - height * height);
    direction.set(radial * Math.cos(azimuth), height, radial * Math.sin(azimuth));
    if (index < count * 0.36) {
      direction.addScaledVector(bandAxis, -direction.dot(bandAxis) * 0.8).normalize();
    }
    direction.multiplyScalar(42 + random() * 22).toArray(positions, index * 3);
    parameters[index * 3] = random();
    parameters[index * 3 + 1] = random();
    parameters[index * 3 + 2] = random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('aStyle', new THREE.BufferAttribute(parameters, 3));

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uDive;
      uniform float uPixelRatio;
      attribute vec3 aStyle;
      varying vec3 vStyle;
      varying float vVisibility;
      ${coreOcclusion}

      void main() {
        vec3 world = (modelMatrix * vec4(position, 1.0)).xyz;
        vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        float brilliant = smoothstep(0.963, 1.0, aStyle.x);
        gl_PointSize = (1.7 + 1.65 * aStyle.x * aStyle.x + 5.3 * brilliant) * uPixelRatio;
        float twinkle = 0.84 + 0.16 * sin(uTime * (0.5 + aStyle.y) + aStyle.z * 48.0);
        vVisibility = twinkle * (1.0 - 0.68 * uDive)
          * (1.0 - beyondHorizon(cameraPosition, world, center));
        vStyle = vec3(aStyle.xy, brilliant);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vStyle;
      varying float vVisibility;

      void main() {
        vec2 p = 2.0 * gl_PointCoord - 1.0;
        float radius = length(p);
        float finePoint = exp(-dot(p, p) * (6.0 + 17.0 * vStyle.z));
        vec2 crossAxes = abs(p);
        float diffraction = exp(-crossAxes.x * 31.0 - crossAxes.y * 4.6)
          + exp(-crossAxes.y * 31.0 - crossAxes.x * 4.6);
        float star = finePoint + vStyle.z * (0.35 * diffraction + 0.12 * exp(-radius * 4.6));
        float brightness = 0.13 + 0.6 * pow(vStyle.x, 2.3) + 0.36 * vStyle.z;
        vec3 color = mix(vec3(0.35, 0.48, 0.78), vec3(1.0, 0.78, 0.64), vStyle.y);
        gl_FragColor = vec4(color * brightness, star * vVisibility);
        ${finishColor}
      }
    `,
  });

  return glints(geometry, material, 0);
}

function createEmbers(uniforms, random) {
  const count = 5700;
  const parameters = new Float32Array(count * 3);
  const variations = new Float32Array(count * 3);
  for (let index = 0; index < count; index++) {
    const radius = 1.89 + Math.pow(random(), 0.84) * 12.6;
    const atmosphere = 0.035 + (radius - 1.2) * 0.062;
    const ejected = random() > 0.86 ? 3.3 : 1;
    parameters[index * 3] = radius;
    parameters[index * 3 + 1] = random() * TAU;
    parameters[index * 3 + 2] = (random() + random() + random() - 1.5) * atmosphere * ejected;
    variations[index * 3] = random();
    variations[index * 3 + 1] = random();
    variations[index * 3 + 2] = random();
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(parameters, 3));
  geometry.setAttribute('aStyle', new THREE.BufferAttribute(variations, 3));
  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uPhase;
      uniform float uPulse;
      uniform float uDive;
      uniform float uPixelRatio;
      attribute vec3 aStyle;
      varying vec2 vTangent;
      varying vec3 vEnergy;
      varying float vStrength;
      varying float vLength;
      ${coreOcclusion}

      vec3 orbitPoint(float radius, float angle, float height) {
        float x = cos(angle) * radius;
        float y = height + 0.05 * sin(angle * 2.0 + radius * 0.8);
        return vec3(x * 0.985585 - y * 0.169182,
                    x * 0.169182 + y * 0.985585,
                    sin(angle) * radius);
      }

      void main() {
        float velocity = (0.18 + 1.48 / pow(position.x, 1.12)) * mix(0.77, 1.22, aStyle.y);
        float angle = position.y + uTime * velocity;
        float radius = position.x + 0.09 * sin(angle * 2.0 + aStyle.x * 8.0);
        float height = position.z * (1.0 + uPulse * 0.24);
        vec3 world = (modelMatrix * vec4(orbitPoint(radius, angle, height), 1.0)).xyz;
        vec3 worldNext = (modelMatrix * vec4(orbitPoint(radius, angle + 0.025, height), 1.0)).xyz;
        vec3 center = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec4 view = viewMatrix * vec4(world, 1.0);
        gl_Position = projectionMatrix * view;
        vec4 next = projectionMatrix * viewMatrix * vec4(worldNext, 1.0);
        vec2 delta = (next.xy / max(0.001, next.w) - gl_Position.xy / max(0.001, gl_Position.w));
        delta.x *= projectionMatrix[1][1] / projectionMatrix[0][0];
        vTangent = normalize(vec2(delta.x, -delta.y) + vec2(0.00001, 0.0));

        float spark = pow(aStyle.x, 8.0);
        float distanceScale = clamp(13.5 / -view.z, 0.44, 3.1);
        gl_PointSize = min(24.0, (1.35 + 4.1 * spark) * distanceScale) * uPixelRatio;
        vLength = 0.13 + spark * 0.45;
        float relativeSpeed = 0.8 + 0.2 * sin(angle * 3.0 + aStyle.z * 9.0);
        float heat = smoothstep(2.0, 10.0, radius);
        vec3 hot = mix(vec3(1.0, 0.35, 0.15), vec3(1.0, 0.83, 0.60), aStyle.y);
        vec3 cool = mix(vec3(0.27, 0.39, 0.76), vec3(0.72, 0.39, 0.99), uPhase * 0.5);
        vEnergy = mix(hot, cool, heat * (0.23 + 0.58 * aStyle.z) + 0.28 * smoothstep(0.75, 2.0, uPhase));
        vStrength = relativeSpeed * mix(0.36, 0.12, heat) * (0.38 + 1.5 * spark)
          * (1.0 + 0.65 * uPulse)
          * (1.0 - 0.4 * uDive)
          * (1.0 - beyondHorizon(cameraPosition, world, center));
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vTangent;
      varying vec3 vEnergy;
      varying float vStrength;
      varying float vLength;

      void main() {
        vec2 p = gl_PointCoord - 0.5;
        float along = dot(p, vTangent);
        float across = dot(p, vec2(-vTangent.y, vTangent.x));
        float trail = exp(-along * along / (0.025 + vLength * 0.065) - across * across * 49.0);
        float aperture = 1.0 - smoothstep(0.34, 0.5, length(p));
        gl_FragColor = vec4(vEnergy * (0.75 + vLength), trail * aperture * vStrength);
        ${finishColor}
      }
    `,
  });
  return glints(geometry, material, 3);
}

function makeRockGeometry(random, detail) {
  const geometry = new THREE.IcosahedronGeometry(1, detail);
  const position = geometry.attributes.position;
  const displacements = new Map();
  for (let index = 0; index < position.count; index++) {
    const x = position.getX(index);
    const y = position.getY(index);
    const z = position.getZ(index);
    const key = [x.toFixed(4), y.toFixed(4), z.toFixed(4)].join(',');
    if (!displacements.has(key)) displacements.set(key, 0.66 + random() * 0.43);
    const displacement = displacements.get(key);
    position.setXYZ(index, x * displacement + y * z * 0.17,
      y * displacement + x * z * 0.23, z * displacement);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function createDebris(uniforms, random) {
  const rockMaterial = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      attribute float aSeed;
      varying vec3 vNormal;
      varying vec3 vWorld;
      varying vec3 vCenter;
      varying vec3 vLocal;
      varying float vSeed;

      void main() {
        mat3 directions = mat3(instanceMatrix);
        vec3 scalesSquared = vec3(dot(directions[0], directions[0]),
                                  dot(directions[1], directions[1]),
                                  dot(directions[2], directions[2]));
        vNormal = normalize(mat3(modelMatrix) * directions * (normal / scalesSquared));
        vWorld = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
        vCenter = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vLocal = position;
        vSeed = aSeed;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPhase;
      uniform float uPulse;
      varying vec3 vNormal;
      varying vec3 vWorld;
      varying vec3 vCenter;
      varying vec3 vLocal;
      varying float vSeed;
      ${coreOcclusion}

      float hashRock(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.11, 0.57, 0.36));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      void main() {
        if (beyondHorizon(cameraPosition, vWorld, vCenter) > 0.5) discard;
        vec3 normal = normalize(vNormal);
        vec3 view = normalize(cameraPosition - vWorld);
        vec3 light = normalize(vCenter - vWorld);
        float face = max(dot(normal, light), 0.0);
        float coolFace = max(dot(normal, normalize(vec3(-0.34, 0.72, 0.20))), 0.0);
        float rim = pow(1.0 - max(0.0, dot(normal, view)), 3.0) * smoothstep(-0.17, 0.7, dot(normal, light));
        float distanceFade = 0.76 + 0.24 * exp(-length(vWorld - vCenter) * 0.13);
        float grain = hashRock(floor(vLocal * 28.0 + vSeed * 19.0));
        float seam = hashRock(floor(vLocal * 9.0 + vSeed * 21.0));
        float pyrite = smoothstep(0.85, 0.98, seam) * smoothstep(0.62, 1.0, grain);
        vec3 ore = mix(vec3(0.016, 0.0078, 0.0067), vec3(0.009, 0.009, 0.024), uPhase * 0.36);
        vec3 lightColor = mix(vec3(0.31, 0.14, 0.061), vec3(0.20, 0.125, 0.36), uPhase * 0.42);
        vec3 color = ore * (0.43 + 0.42 * grain);
        color += vec3(0.011, 0.014, 0.026) * coolFace;
        color += lightColor * (0.22 * face * face + 0.47 * rim + 0.6 * face * pyrite)
          * distanceFade * (1.0 + 0.32 * uPulse);
        gl_FragColor = vec4(color, 1.0);
        ${finishColor}
      }
    `,
  });

  const object = new THREE.Object3D();
  const banks = [];
  const standoutRocks = [
    { position: [3.9, -2.48, 1.1], size: 0.33 },
    { position: [-3.52, 2.56, 0.8], size: 0.19 },
    { position: [4.72, -2.22, 2.25], size: 0.14 },
    { position: [5.74, 1.57, 2.13], size: 0.18 },
    { position: [-4.22, 0.02, -1.2], size: 0.16 },
    { position: [2.41, 2.87, 1.6], size: 0.13 },
  ];

  for (let batch = 0; batch < 3; batch++) {
    const count = batch === 0 ? 18 : 14;
    const geometry = makeRockGeometry(random, batch === 2 ? 0 : 1);
    const data = [];
    const seeds = new Float32Array(count);
    for (let index = 0; index < count; index++) {
      const radius = 4.2 + random() * 8.7;
      const angle = random() * TAU;
      const height = (random() - 0.5) * (2.8 + radius * 0.25);
      const x = Math.cos(angle) * radius;
      const standout = batch === 0 ? standoutRocks[index] : undefined;
      seeds[index] = random();
      const start = standout?.position || [
        x * Math.cos(DISK_ROLL) - height * Math.sin(DISK_ROLL),
        x * Math.sin(DISK_ROLL) + height * Math.cos(DISK_ROLL),
        Math.sin(angle) * radius,
      ];

      const size = standout?.size ?? (0.035 + Math.pow(random(), 2.7) * 0.16);
      data.push({
        start,
        size,
        shape: [0.78 + random() * 0.72, 0.66 + random() * 0.6, 0.76 + random() * 0.56],
        rotation: [random() * TAU, random() * TAU, random() * TAU],
        spin: 0.05 + random() * 0.17,
        speed: 0.014 + random() * 0.025,
        offset: random() * TAU,
      });
    }

    geometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    const mesh = new THREE.InstancedMesh(geometry, rockMaterial, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    banks.push({ mesh, data });
  }

  function update(time, dive) {
    for (const { mesh, data } of banks) {
      for (let index = 0; index < data.length; index++) {
        const { start, size, shape, rotation, spin, speed, offset } = data[index];
        const angle = time * speed;
        const sine = Math.sin(angle);
        const cosine = Math.cos(angle);
        object.position.set(start[0] * cosine - start[2] * sine,
          start[1] + Math.sin(angle * 2 + offset) * 0.13 - dive * start[1] * 0.2,
          start[0] * sine + start[2] * cosine);
        object.rotation.set(rotation[0] + time * spin, rotation[1] - time * spin * 0.7,
          rotation[2] + time * spin * 0.37);
        object.scale.set(size * shape[0], size * shape[1], size * shape[2]);
        object.updateMatrix();
        mesh.setMatrixAt(index, object.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  return { meshes: banks.map(({ mesh }) => mesh), update };
}

function createDiveStreaks(uniforms, random) {
  const count = 212;
  const corners = [0, -1, 1, 1, 1, -1, 0, -1, 0, 1, 1, 1];
  const coordinates = new Float32Array(count * 18);
  const ribbons = new Float32Array(count * 12);
  for (let index = 0; index < count; index++) {
    const azimuth = random() * TAU;
    const shift = random();
    const radius = 0.1 + Math.pow(random(), 0.65) * 3.7;
    for (let vertex = 0; vertex < 6; vertex++) {
      coordinates.set([azimuth, shift, radius], index * 18 + vertex * 3);
    }
    ribbons.set(corners, index * 12);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(coordinates, 3));
  geometry.setAttribute('aCorner', new THREE.BufferAttribute(ribbons, 2));
  const streakUniforms = { ...uniforms, uViewport: { value: new THREE.Vector2(1, 1) } };
  const material = new THREE.ShaderMaterial({
    uniforms: streakUniforms,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uDive;
      uniform vec2 uViewport;
      attribute vec2 aCorner;
      varying float vAlpha;
      varying float vTint;
      varying vec2 vRibbon;

      vec4 projectStreak(vec2 center, vec2 direction, float radius, float depth) {
        return projectionMatrix * vec4(direction * radius + center * depth, -depth, 1.0);
      }

      void main() {
        float warp = smoothstep(0.08, 0.62, uDive) * (1.0 - smoothstep(0.84, 1.0, uDive));
        float progress = fract(position.y + uTime * (0.38 + 0.12 * position.z));
        float depth = 1.1 + progress * 19.0;
        float extension = warp * (0.6 + position.z * 1.32);
        float angle = position.x + progress * (0.11 + 0.25 * warp);
        float radius = position.z * (1.0 + 0.41 * progress);
        vec3 origin = (modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec2 convergence = origin.xy / max(2.0, -origin.z) * 0.88;
        vec2 direction = vec2(cos(angle), sin(angle));
        vec4 nearEnd = projectStreak(convergence, direction, radius, depth);
        vec4 farEnd = projectStreak(convergence, direction, radius, depth + extension);
        vec2 segment = (nearEnd.xy / nearEnd.w - farEnd.xy / farEnd.w) * uViewport;
        vec2 tangent = normalize(segment + vec2(1e-5, 0.0));
        vec2 across = vec2(-tangent.y, tangent.x);
        float width = mix(0.69, 2.38, pow(position.y, 3.0)) * (1.0 - aCorner.x * 0.41);
        gl_Position = mix(nearEnd, farEnd, aCorner.x);
        gl_Position.xy += across * aCorner.y * width * gl_Position.w * 2.0 / uViewport;
        vAlpha = warp * smoothstep(0.0, 0.19, progress) * (1.0 - smoothstep(0.53, 1.0, progress))
          * (0.28 + 0.68 * position.y) * smoothstep(0.26, 1.1, position.z);
        vTint = position.y;
        vRibbon = aCorner;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uPhase;
      varying float vAlpha;
      varying float vTint;
      varying vec2 vRibbon;

      void main() {
        float crossFade = exp(-vRibbon.y * vRibbon.y * 3.7) * (1.0 - smoothstep(0.67, 1.0, abs(vRibbon.y)));
        float lengthFade = smoothstep(0.0, 0.14, vRibbon.x) * pow(1.0 - vRibbon.x, 1.65);
        vec3 color = mix(vec3(1.0, 0.45, 0.22), vec3(0.59, 0.49, 1.0),
          (uPhase * 0.22 + 0.47 * vTint));
        gl_FragColor = vec4(color, vAlpha * crossFade * lengthFade);
        ${finishColor}
      }
    `,
  });
  const streaks = new THREE.Mesh(geometry, material);
  streaks.frustumCulled = false;
  streaks.renderOrder = 4;
  streaks.visible = false;
  streaks.onBeforeRender = (renderer) => {
    renderer.getDrawingBufferSize(streakUniforms.uViewport.value);
  };
  return streaks;
}

export function createDrift() {
  const random = randomSource(0x731859a1);
  const group = new THREE.Group();
  const uniforms = {
    uTime: { value: 0 },
    uPhase: { value: 0 },
    uDive: { value: 0 },
    uPulse: { value: 0 },
    uPixelRatio: { value: 1 },
  };
  const stars = createStars(uniforms, random);
  const embers = createEmbers(uniforms, random);
  const debris = createDebris(uniforms, random);
  const streaks = createDiveStreaks(uniforms, random);
  group.add(stars, embers, ...debris.meshes, streaks);
  debris.update(0, 0);

  return {
    group,
    update({ time = 0, phase = 0, dive = 0, pulse = 0, reducedMotion = false }) {
      uniforms.uTime.value = time;
      uniforms.uPhase.value = phase;
      uniforms.uDive.value = dive;
      uniforms.uPulse.value = pulse;
      streaks.visible = !reducedMotion && dive > 0.085 && dive < 0.995;
      debris.update(time, dive);
    },
  };
}
