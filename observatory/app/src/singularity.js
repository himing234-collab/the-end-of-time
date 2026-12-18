import * as THREE from 'three';

const HORIZON_RADIUS = 1.55;
const DISC_ROLL = 0.17;

function flowAtlas() {
  const width = 1024;
  const height = 256;
  const pixels = new Uint8Array(width * height * 4);
  let seed = 975013;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  function field(columns, rows) {
    const values = Float32Array.from({ length: columns * rows }, random);
    return (u, v) => {
      const x = u * columns;
      const y = v * rows;
      const ix = Math.floor(x);
      const iy = Math.floor(y);
      const nextX = (ix + 1) % columns;
      const nextY = (iy + 1) % rows;
      const fx = x - ix;
      const fy = y - iy;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const a = THREE.MathUtils.lerp(values[iy * columns + ix], values[iy * columns + nextX], sx);
      const b = THREE.MathUtils.lerp(values[nextY * columns + ix], values[nextY * columns + nextX], sx);
      return THREE.MathUtils.lerp(a, b, sy);
    };
  }

  const billow = field(12, 13);
  const eddy = field(32, 29);
  const braid = field(19, 79);
  const fibre = field(9, 202);
  const knot = field(43, 139);
  const filament = field(6, 248);
  for (let y = 0; y < height; y += 1) {
    const v = y / height;
    for (let x = 0; x < width; x += 1) {
      const u = x / width;
      const index = (y * width + x) * 4;
      pixels[index] = 255 * (0.7 * billow(u, v) + 0.3 * eddy(u, v));
      pixels[index + 1] = 255 * (0.63 * braid(u, v) + 0.37 * fibre(u, v));
      pixels[index + 2] = 255 * (0.65 * eddy(u, v) + 0.35 * knot(u, v));
      pixels[index + 3] = 255 * filament(u, v);
    }
  }

  const atlas = new THREE.DataTexture(pixels, width, height);
  atlas.wrapS = THREE.RepeatWrapping;
  atlas.wrapT = THREE.RepeatWrapping;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = true;
  atlas.needsUpdate = true;
  return atlas;
}

const vertexShader = /* glsl */ `
  varying vec3 vWorld;

  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  uniform sampler2D uFlow;
  uniform vec3 uOrigin;
  uniform vec3 uDiscNormal;
  uniform float uHorizon;
  uniform float uTime;
  uniform float uPhase;
  uniform float uDive;
  uniform float uPulse;
  uniform float uQuality;
  varying vec3 vWorld;

  const float TAU = 6.28318530718;

  float bell(float x, float width) {
    return exp(-x * x / (width * width));
  }

  vec4 over(vec4 front, vec4 back) {
    return front + back * (1.0 - front.a);
  }

  vec3 palette(float temperature, float coldBias) {
    float phase = smoothstep(0.2, 2.0, uPhase);
    vec3 cool = mix(vec3(0.42, 0.065, 0.038), vec3(0.23, 0.065, 0.58), phase);
    vec3 mid = mix(vec3(1.0, 0.37, 0.13), vec3(0.64, 0.30, 1.15), phase);
    vec3 hot = mix(vec3(1.0, 0.83, 0.66), vec3(0.92, 0.80, 1.0), phase);
    float heat = clamp(temperature, 0.0, 1.0);
    vec3 color = mix(cool, mid, smoothstep(0.04, 0.59, heat));
    color = mix(color, hot, smoothstep(0.42, 0.94, heat));
    vec3 violet = mix(vec3(0.29, 0.13, 0.34), vec3(0.37, 0.18, 1.0), phase);
    return mix(color, violet * (0.7 + heat * 0.5), coldBias);
  }

  vec4 flow(float angle, float radius, float lod) {
    float r = max(radius, 1.5);
    float angularVelocity = 0.31 * pow(2.7 / r, 1.17);
    float u = angle / TAU - uTime * angularVelocity / TAU + 0.17 * log(r);
    float v = 0.108 * r;
    vec4 macro = textureLod(uFlow, vec2(u, v), lod);
    float shear = (macro.r - 0.5) * (0.041 + r * 0.006) + sin(angle * 3.0 + r * 1.2 - uTime * 0.12) * 0.009;
    vec4 strand = textureLod(uFlow, vec2(u + macro.b * 0.023, v + shear), lod);
    float fine = strand.a;
    if (uQuality > 0.45) {
      fine = mix(fine, textureLod(uFlow, vec2(u * 2.0 + 0.21, v * 1.58 + 0.53 - shear * 0.8), lod).a, 0.44);
    }
    float fibre = smoothstep(0.25, 0.86, strand.g * 0.68 + fine * 0.32);
    float spark = pow(clamp(strand.g * 0.59 + fine * 0.41, 0.0, 1.0), 4.2);
    return vec4(macro.r, fibre, spark, strand.b);
  }

  vec4 plasma(vec3 p, vec3 view, float lens, float lod) {
    float r = length(p);
    if (r < 1.8 || r > 12.0) return vec4(0.0);

    vec3 discX = normalize(vec3(uDiscNormal.y, -uDiscNormal.x, 0.0));
    vec3 discZ = normalize(cross(discX, uDiscNormal));
    float angle = atan(dot(p, discZ), dot(p, discX));
    vec4 fluid = flow(angle, r, lod);
    float radialOffset = (fluid.x - 0.5) * 0.24 + (fluid.w - 0.5) * 0.19;
    float distanceToInner = r - 2.28 + radialOffset;
    float edge = smoothstep(-0.23, 0.28, distanceToInner);
    float fadingEdge = 1.0 - smoothstep(5.55, 11.8, r + fluid.x * 2.15 - 0.49);
    float innerPower = edge * exp(-0.53 * max(distanceToInner, 0.0)) * fadingEdge;
    float flowPower = 0.105 + fluid.y * 0.63 + fluid.z * 1.89;
    float doppler = dot(normalize(cross(uDiscNormal, p)), view);
    float beam = 0.50 + 0.67 * pow(clamp(0.5 + 0.5 * doppler, 0.0, 1.0), 1.58);
    beam *= 0.81 + 0.36 * fluid.x;
    float furrows = mix(0.37, 1.0, smoothstep(0.23, 0.72, fluid.w));
    float heat = clamp(0.89 - distanceToInner * 0.21 + fluid.y * 0.54 - fluid.w * 0.20, 0.0, 1.0);
    float cool = smoothstep(2.85, 9.8, r) * (0.24 + fluid.x * 0.71);
    float luminosity = innerPower * flowPower * beam * furrows;
    float whiteKnot = bell(distanceToInner - 0.26 + fluid.y * 0.12, 0.33) * fluid.z * beam;
    vec3 color = palette(heat, cool * (0.88 - lens * 0.28)) * (luminosity * 2.03 + whiteKnot * 1.53);
    float alpha = innerPower * (0.19 + luminosity * 0.60);
    return vec4(color, clamp(alpha, 0.0, 0.94));
  }

  vec4 photonImage(float impact, float theta, float signedInclination, float lod) {
    float gap = impact - uHorizon;
    float inclination = abs(signedInclination);
    float side = mix(-1.0, 1.0, smoothstep(-0.12, 0.12, signedInclination));
    float elevation = sin(theta) * side;
    float edgeOn = 0.24 * (1.0 - abs(side)) * abs(sin(theta));
    float firstLight = max(0.0, elevation) + edgeOn;
    float secondLight = max(0.0, -elevation) + edgeOn;
    float azimuth = 0.67 + 0.33 * cos(theta - 0.64);
    float ripples = 0.017 * sin(theta * 3.0 - uTime * 0.23) + 0.009 * sin(theta * 13.0 + uTime * 0.29);
    float upper = firstLight * (0.65 + 0.35 * azimuth);
    float lower = secondLight * (0.23 + 0.13 * azimuth);
    vec4 filaments = flow(theta + 0.35, 2.45 + gap * (10.5 - firstLight * 2.5) + ripples * 6.0, lod);
    float rimVariation = 0.66 + filaments.x * 0.38 + filaments.y * 0.32;
    float rimOccultation = 1.0 - smoothstep(0.08, 0.83, secondLight) * 0.63;
    float edge = bell(gap - 0.015, 0.011) * (0.22 + 0.35 * azimuth + 0.42 * upper) * rimVariation * rimOccultation;
    float secondary = bell(gap - 0.048 - ripples * 0.19, 0.011) * (0.13 + 0.32 * upper);
    float arcCenter = 0.109 + upper * (0.16 + 0.20 * inclination) + lower * 0.13;
    float arcWidth = 0.027 + upper * (0.062 + 0.11 * inclination) + lower * 0.13;
    float arc = bell(gap - arcCenter + ripples, arcWidth) * (upper * 0.75 + lower * 0.54 + 0.025);
    float glow = bell(gap - 0.11 - 0.13 * upper, 0.37 + upper * 0.31) * (0.033 + 0.066 * upper + lower * 0.09);
    float braids = 0.11 + filaments.y * 0.75 + filaments.z * 0.95;
    float wisps = bell(gap - arcCenter - (0.19 + filaments.x * 0.12), 0.15 + 0.17 * upper) * (upper * 0.15 + lower * 0.22) * pow(filaments.w, 2.1);
    vec3 warm = palette(0.96, 0.025);
    vec3 cool = palette(0.46, 0.85);
    float intensity = edge * 1.58 + secondary * 0.65 + arc * braids * 1.52 + wisps;
    vec3 light = warm * intensity + cool * (glow + wisps * 0.9);
    return vec4(light, clamp(intensity * 0.29 + glow * 0.6, 0.0, 0.91));
  }

  void main() {
    vec3 ro = cameraPosition - uOrigin;
    vec3 ray = normalize(vWorld - cameraPosition);
    float rayFootprint = max(length(dFdx(ray)), length(dFdy(ray)));
    float nearDistance = max(0.0, dot(-ro, ray));
    vec3 closest = ro + ray * nearDistance;
    float impact = length(closest);
    if (impact > 12.25) discard;

    vec3 view = normalize(ro);
    float signedInclination = dot(uDiscNormal, view);
    float inclination = abs(signedInclination);
    vec3 normal = uDiscNormal * (signedInclination < 0.0 ? -1.0 : 1.0);
    vec3 up = uDiscNormal - view * signedInclination;
    up = normalize(up + vec3(0.0, 0.0001, 0.0));
    vec3 across = normalize(cross(up, view));
    float theta = atan(dot(closest, up), dot(closest, across));
    float shadow = 1.0 - smoothstep(uHorizon - 0.006, uHorizon + 0.016, impact);

    vec4 behind = vec4(0.0);
    vec4 foreground = vec4(0.0);
    float planeHeight = dot(ro, normal);
    float facing = dot(ray, normal);
    if (facing < -0.001) {
      float travel = -planeHeight / facing;
      if (travel > 0.0) {
        vec3 p = ro + travel * ray;
        float texelFootprint = travel * rayFootprint * 30.0 / max(0.12, abs(facing));
        float lod = max(0.0, log2(texelFootprint));
        vec4 plane = plasma(p, view, 0.0, lod);
        float perspective = clamp(abs(facing) * 4.0 + 0.6, 0.68, 1.0) * smoothstep(0.009, 0.093, inclination);
        float frontWeight = 1.0 - smoothstep(-0.12, 0.32, travel - nearDistance);
        foreground = plane * perspective * frontWeight;
        behind = plane * (0.73 * perspective * (1.0 - frontWeight));
      }
    }

    // A bent outgoing ray reveals far-side gas over the silhouette of the horizon.
    if (impact > uHorizon && impact < 4.1) {
      float gap = impact - uHorizon;
      float bend = 0.66 * exp(-gap * 3.05) + 0.115 / (1.0 + gap * 2.2);
      vec3 outgoing = normalize(ray * cos(bend) - normalize(closest) * sin(bend));
      float planeSlope = dot(normal, outgoing);
      if (abs(planeSlope) > 0.003) {
        float travel = -dot(closest, normal) / planeSlope;
        if (travel > 0.12 && travel < 12.0) {
          vec3 p = closest + outgoing * travel;
          float lensWeight = (1.0 - smoothstep(0.35, 1.74, gap)) * smoothstep(0.004, 0.051, gap);
          float visibleSide = sin(theta) * (signedInclination < 0.0 ? -1.0 : 1.0);
          lensWeight *= smoothstep(0.08, 0.35, inclination) * (0.35 + 0.65 * smoothstep(-0.22, 0.55, visibleSide));
          float lod = max(0.0, log2((travel + nearDistance) * rayFootprint * 38.0 / max(0.11, abs(planeSlope))));
          behind = over(plasma(p, view, 1.0, lod) * lensWeight * 0.58, behind);
        }
      }
    }

    // Finite disc thickness keeps its glowing edge visible during an equatorial crossing.
    if (inclination < 0.10) {
      float width = 0.055 + 0.034 * abs(dot(closest, across));
      float offset = dot(closest, up);
      float edgeWeight = bell(offset, width) * (1.0 - smoothstep(0.012, 0.10, inclination));
      vec3 frontDisc = normalize(view - uDiscNormal * signedInclination);
      vec3 p = across * dot(closest, across) + frontDisc * (2.22 + 0.18 * sin(offset * 17.0));
      vec4 edgeDisc = plasma(p, view, 0.0, 0.0) * edgeWeight;
      foreground = over(edgeDisc, foreground);
    }

    vec4 body = over(vec4(vec3(0.00025, 0.00017, 0.00032) * shadow, shadow), behind);
    if (impact > uHorizon - 0.025 && impact < uHorizon + 2.85) {
      float polarFade = 1.0 - smoothstep(0.65, 0.98, inclination);
      float lod = max(0.0, log2(rayFootprint * nearDistance * 142.0));
      float screenedByDisc = 1.0 - smoothstep(0.04, 0.27, foreground.a) * 0.89;
      vec4 ring = photonImage(impact, theta, signedInclination, lod) * (0.67 + 0.33 * polarFade) * screenedByDisc;
      body = over(ring * (1.0 - smoothstep(0.55, 0.93, shadow)), body);
    }

    // The extended low-density glow surrounds the fine strands without washing out the shadow.
    float glowDistance = max(0.0, impact - uHorizon);
    float glow = exp(-glowDistance * 1.78) * (1.0 - shadow);
    float haloAxis = abs(dot(closest, up));
    vec3 halo = palette(0.37, 0.58 + 0.28 * sin(theta + 0.3));
    body.rgb += halo * glow * (0.024 + 0.023 * bell(haloAxis, 0.55));
    body.a = max(body.a, glow * 0.17);
    vec4 result = over(foreground, body);
    if (result.a < 0.0015) discard;

    float intensity = 1.0 + uPulse * 0.34 + uDive * 0.3;
    #ifdef DIRECT_OUTPUT
      // Approximate premultiplied light directly on an 8-bit framebuffer.
      gl_FragColor = vec4(1.0 - exp(-result.rgb * intensity), result.a);
    #else
      gl_FragColor = vec4(result.rgb * intensity / max(0.0001, result.a), result.a);
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export function createSingularity({ hdr = true } = {}) {
  const group = new THREE.Group();
  group.name = 'Singularity';

  const uniforms = {
    uFlow: { value: flowAtlas() },
    uOrigin: { value: new THREE.Vector3() },
    uDiscNormal: { value: new THREE.Vector3(-Math.sin(DISC_ROLL), Math.cos(DISC_ROLL), 0) },
    uHorizon: { value: HORIZON_RADIUS },
    uTime: { value: 0 },
    uPhase: { value: 0 },
    uDive: { value: 0 },
    uPulse: { value: 0 },
    uQuality: { value: 1 },
  };
  const material = new THREE.ShaderMaterial({
    name: 'Accretion and lensing',
    uniforms,
    vertexShader,
    fragmentShader,
    defines: hdr ? {} : { DIRECT_OUTPUT: 1 },
    transparent: true,
    premultipliedAlpha: !hdr,
    depthWrite: false,
  });
  const surface = new THREE.Mesh(new THREE.PlaneGeometry(38, 38), material);
  surface.renderOrder = 1;
  surface.frustumCulled = false;
  group.add(surface);

  const parentRotation = new THREE.Quaternion();
  const originalNormal = uniforms.uDiscNormal.value.clone();
  const cameraRotation = new THREE.Quaternion();

  function update({ time = 0, phase = 0, dive = 0, pulse = 0, camera, quality = 1 }) {
    group.getWorldPosition(uniforms.uOrigin.value);
    group.getWorldQuaternion(parentRotation);
    uniforms.uDiscNormal.value.copy(originalNormal).applyQuaternion(parentRotation);
    if (camera) {
      camera.getWorldQuaternion(cameraRotation);
      surface.quaternion.copy(parentRotation.invert()).multiply(cameraRotation);
    }
    uniforms.uTime.value = time;
    uniforms.uPhase.value = phase;
    uniforms.uDive.value = dive;
    uniforms.uPulse.value = pulse;
    uniforms.uQuality.value = quality;
  }

  return { group, update, horizonRadius: HORIZON_RADIUS };
}
