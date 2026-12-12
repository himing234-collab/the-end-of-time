export const blackholeFrag = /* glsl */ `
  precision highp float;

  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uTimeScale;
  uniform vec3 uCamPos;
  uniform vec3 uCamRight;
  uniform vec3 uCamUp;
  uniform vec3 uCamForward;
  uniform float uTanFov;
  uniform float uAspect;
  uniform int uSteps;
  uniform float uDive;
  uniform float uDiskGain;
  uniform float uShowDisk;
  uniform float uMass;
  uniform float uReverse;
  uniform float uFreeze;
  uniform float uExposure;
  uniform float uShadowRadius;

  varying vec2 vUv;
  varying vec2 vScreen;

  #define PI 3.141592653589793
  #define MAX_STEPS 260
  #define HORIZON 1.0
  #define INNER 2.35
  #define OUTER 11.0
  #define BOUND 13.0

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    return vec2(
      hash21(p + vec2(17.17, 91.3)),
      hash21(p + vec2(43.7, 7.31))
    );
  }

  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    float value = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      value += amplitude * noise2(p);
      p = p * 2.03 + vec2(11.7, 5.3);
      amplitude *= 0.5;
    }
    return value;
  }

  float starLayer(vec3 d, float scale, float threshold, float size, float seed) {
    vec2 sph = vec2(
      atan(d.z, d.x) / (2.0 * PI),
      asin(clamp(d.y, -1.0, 1.0)) / PI
    );
    vec2 p = sph * vec2(scale, scale * 0.5);
    vec2 id = floor(p);
    vec2 f = fract(p) - 0.5;
    float h = hash21(id + seed);
    if (h < threshold) return 0.0;
    vec2 offset = (hash22(id + seed * 7.31) - 0.5) * 0.72;
    float dist = length(f - offset);
    float core = smoothstep(size, 0.0, dist);
    float glow = exp(-dist * 34.0) * 0.18;
    float twinkle = 0.72 + 0.28 * sin(uTime * (1.1 + h * 2.3) + h * 41.0);
    return (core + glow) * smoothstep(threshold, 1.0, h) * twinkle;
  }

  vec3 skyColor(vec3 d) {
    float y = d.y;
    vec3 col = mix(
      vec3(0.0028, 0.0042, 0.0110),
      vec3(0.0100, 0.0150, 0.0400),
      smoothstep(-0.85, 0.9, y)
    );

    vec3 bandNormal = normalize(vec3(0.15, 0.82, 0.55));
    float bandDistance = abs(dot(d, bandNormal));
    float band = exp(-pow(bandDistance * 3.25, 2.0));

    float n1 = fbm(d.xz * 3.1 + d.y * 2.2 + 3.0);
    float n2 = fbm(d.xz * 6.4 - d.y * 4.1 + 11.0);
    vec3 nebula = mix(
      vec3(0.014, 0.024, 0.068),
      vec3(0.075, 0.020, 0.110),
      smoothstep(0.25, 0.82, n1)
    );
    nebula += vec3(0.120, 0.050, 0.014) * pow(max(n2, 0.0), 3.0);
    col += nebula * band * 1.1;
    col += vec3(0.007, 0.015, 0.029) * (0.45 + 0.55 * n1);
    col += vec3(0.045, 0.014, 0.004) * pow(max(n2, 0.0), 2.2) * band * 0.65;

    float s1 = starLayer(d, 520.0, 0.9960, 0.052, 1.0);
    float s2 = starLayer(d, 260.0, 0.9910, 0.080, 2.0);
    float s3 = starLayer(d, 110.0, 0.9790, 0.120, 3.0);
    float s4 = starLayer(d, 38.0, 0.9580, 0.170, 7.0);
    vec3 star = vec3(0.72, 0.84, 1.0) * s1 * 1.4
              + vec3(1.0, 0.84, 0.62) * s2 * 2.2
              + vec3(1.0, 0.94, 0.84) * s3 * 3.8
              + vec3(1.0, 0.90, 0.74) * s4 * 5.2;
    col += star;

    return col;
  }

  float diskDensity(float r, float a) {
    float fadeIn = smoothstep(INNER, INNER + 0.34, r);
    float fadeOut = 1.0 - smoothstep(OUTER - 2.6, OUTER, r);
    float radial = pow(max(0.0, 1.0 - (r - INNER) / (OUTER - INNER)), 1.22);

    float spiral = a * 3.0 - log(max(r, 0.001)) * 9.0 + uTime * uTimeScale * 1.35;
    vec2 q = vec2(cos(spiral), sin(spiral)) * (r * 2.15);
    float n = fbm(q * 1.35 + vec2(0.0, uTime * uTimeScale * 0.24));
    float n2 = fbm(q * 3.2 + vec2(5.7, 1.3) + uTime * uTimeScale * 0.06);

    float arm = 0.50 + 0.50 * sin(a * 2.0 - log(max(r, 0.001)) * 7.0 + n * 4.0);
    float lanes = smoothstep(0.30, 0.64, n2);
    float fine = 0.58 + 0.42 * sin(
      a * 24.0 + log(max(r, 0.001)) * 30.0 - uTime * uTimeScale * 6.0 + n * 7.0
    );
    float detail = noise2(q * 9.0 + vec2(3.1, 7.7));
    float ringBands = 0.72 + 0.28 * sin(
      log(max(r, 0.001)) * 46.0 - uTime * uTimeScale * 1.8 + n * 5.0
    );
    return fadeIn * fadeOut * radial
         * (0.16 + 1.30 * n)
         * (0.28 + 0.96 * lanes)
         * (0.46 + 0.54 * arm)
         * (0.50 + 0.66 * detail)
         * ringBands
         * fine;
  }

  vec3 diskPalette(float r) {
    float t = clamp(INNER / r, 0.0, 1.0);
    vec3 outer = vec3(0.42, 0.045, 0.006);
    vec3 middle = vec3(1.0, 0.28, 0.030);
    vec3 inner = vec3(1.0, 0.78, 0.48);
    vec3 hot = vec3(1.0, 0.975, 0.91);
    vec3 c = mix(outer, middle, smoothstep(0.15, 0.52, t));
    c = mix(c, inner, smoothstep(0.52, 0.82, t));
    c = mix(c, hot, smoothstep(0.90, 1.0, t));
    return c;
  }

  vec3 diskEmission(vec3 p, float r, float a, float dens) {
    vec3 tangent = normalize(vec3(-p.z, 0.0, p.x));
    vec3 toCamera = normalize(uCamPos - p);
    float doppler = clamp(1.0 + 0.44 * dot(tangent, toCamera), 0.58, 1.52);
    float beaming = pow(doppler, 1.5);
    vec3 col = diskPalette(r) * dens * (0.48 + 0.82 * beaming);
    col += diskPalette(r) * dens * 0.22;
    col *= mix(
      vec3(0.92, 0.50, 0.26),
      vec3(0.74, 0.92, 1.28),
      smoothstep(0.9, 1.5, doppler)
    );
    col = mix(col, col * vec3(0.55, 0.82, 1.35) + vec3(0.010, 0.050, 0.120), uReverse * 0.55);
    col += vec3(1.0, 0.91, 0.72) * exp(-(r - INNER) * 2.6) * 1.7;
    col *= 0.91 + 0.09 * sin(uTime * 2.4 + a * 18.0 + r * 4.0);
    return col;
  }

  bool raySphere(vec3 ro, vec3 rd, float radius, out float tNear, out float tFar) {
    float b = dot(ro, rd);
    float c = dot(ro, ro) - radius * radius;
    float discriminant = b * b - c;
    if (discriminant < 0.0) return false;
    float root = sqrt(discriminant);
    tNear = -b - root;
    tFar = -b + root;
    return tFar > 0.0;
  }

  void main() {
    vec2 ndc = vUv * 2.0 - 1.0;
    vec3 rayDirection = normalize(
      uCamForward
      + uCamRight * (ndc.x * uTanFov * uAspect)
      + uCamUp * (ndc.y * uTanFov)
    );

    vec3 color = vec3(0.0);
    float transmittance = 1.0;
    float minRadius = 1.0e9;
    bool captured = false;
        vec2 screenP = (vScreen - 0.5) * vec2(uAspect, 1.0);
    float screenR = length(screenP);
    float shadowUV = uShadowRadius * 0.5;
    float shadowMask = smoothstep(shadowUV - 0.004, shadowUV + 0.004, screenR);
    float holeTravel = dot(-uCamPos, rayDirection);

    float tNear = 0.0;
    float tFar = 0.0;
    bool hitBound = raySphere(uCamPos, rayDirection, BOUND * uMass, tNear, tFar);

    if (hitBound) {
      vec3 p = uCamPos + rayDirection * max(tNear, 0.0);
      vec3 v = rayDirection;
      vec3 angularMomentum = cross(p, v);
      float h2 = dot(angularMomentum, angularMomentum);

      for (int i = 0; i < MAX_STEPS; i++) {
        if (i >= uSteps) break;

        float r2 = dot(p, p);
        float r = sqrt(r2);
        minRadius = min(minRadius, r);

        if (r < HORIZON * uMass * 1.005) {
          captured = true;
          break;
        }

        float dt = (0.014 + 0.023 * r) * (1.0 + uDive * 0.22) * uMass;
        dt = clamp(dt, 0.014, 0.58);

        vec3 acceleration = -1.5 * uMass * h2 * p / (r2 * r2 * r);
        vec3 previous = p;
        float previousY = p.y;

        v += acceleration * dt;
        p += v * dt;

        float newRadius = length(p);
        minRadius = min(minRadius, newRadius);

        if (previousY * p.y < 0.0) {
          float t = previousY / (previousY - p.y);
          vec3 hitPoint = mix(previous, p, t);
          float diskRadius = length(hitPoint.xz);
          float scaledRadius = diskRadius / uMass;
          float travel = length(hitPoint - uCamPos);
          bool inFrontOfHole = travel < holeTravel;
          if (scaledRadius > INNER && scaledRadius < OUTER && (inFrontOfHole || screenR > shadowUV)) {
            float angle = atan(hitPoint.z, hitPoint.x);
            float dens = diskDensity(scaledRadius, angle);
            vec3 emission = diskEmission(hitPoint, scaledRadius, angle, dens);
            float alpha = smoothstep(0.03, 0.22, dens) * 0.99
                        * smoothstep(INNER, INNER + 0.12, scaledRadius);
            color += transmittance * emission * alpha * uShowDisk;
            transmittance *= 1.0 - alpha * 0.92 * uShowDisk;
          }
        }

        float radiusXZ = length(p.xz);
        float scaledXZ = radiusXZ / uMass;
        float volumeTravel = length(p - uCamPos);
        bool volumeInFront = volumeTravel < holeTravel;
        if (scaledXZ > INNER && scaledXZ < OUTER && abs(p.y) < 1.15 * uMass && (volumeInFront || screenR > shadowUV)) {
          float thickness = (0.16 + 0.050 * scaledXZ) * uMass;
          float vertical = exp(-0.5 * pow(p.y / thickness, 2.0));
          float angle = atan(p.z, p.x);
          float n = noise2(vec2(
            scaledXZ * 5.0 - uTime * uTimeScale * 1.2,
            angle * 20.0 + scaledXZ * 2.2 - uTime * uTimeScale * 4.0
          ));
          float base = smoothstep(INNER, INNER + 0.4, scaledXZ)
                     * (1.0 - smoothstep(OUTER - 3.0, OUTER, scaledXZ));
          float volume = base * vertical * (0.42 + 0.58 * n);
          volume *= 0.60 + 0.40 * sin(angle * 12.0 - scaledXZ * 4.0 + uTime * 2.0);
          color += transmittance * diskPalette(scaledXZ) * volume * dt * 0.10 * uShowDisk;
          transmittance *= exp(-volume * dt * 0.05 * uShowDisk);
        }

        if (transmittance < 0.018) break;
      }

      if (!captured) {
        vec3 escapedDirection = normalize(v);
        color += transmittance * skyColor(escapedDirection) * shadowMask;
      }
    } else {
      color = skyColor(rayDirection) * shadowMask;
    }

    // The photon ring is an art-directed lensing signature: it outlines the
    // shadow even when the near side of the disk passes in front of it.
        float ringSharp = exp(-abs(screenR - shadowUV) * 300.0);
    float ringSoft = exp(-abs(screenR - shadowUV) * 34.0);
    float ringAngle = atan(screenP.y, screenP.x);
    float ringPulse = 0.84 + 0.16 * noise2(vec2(ringAngle * 7.0, screenR * 12.0 + uTime * 0.2));
    float side = screenP.x / max(screenR, 0.0001);
    vec3 ringColor = mix(vec3(1.0, 0.26, 0.040), vec3(1.0, 0.93, 0.74), ringSharp);
    ringColor = mix(ringColor, vec3(0.68, 0.88, 1.35), smoothstep(0.15, 0.9, side) * 0.38);
    color += ringColor * (ringSharp * 0.95 + ringSoft * 0.10) * ringPulse * shadowMask * uDiskGain;

    float shadowDarken = shadowMask;
    color *= shadowDarken;

    color = mix(color, color * vec3(0.78, 0.94, 1.22), uReverse * 0.28);
    color *= uExposure;

    // Paused time: desaturate and cool the whole observatory.
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    vec3 frozen = mix(vec3(luma) * vec3(0.80, 0.91, 1.08), color, 0.30);
    color = mix(color, frozen, uFreeze * 0.72);

    color = max(color, vec3(0.0));
    color += vec3(0.0012, 0.0018, 0.0040) * (1.0 - smoothstep(0.0, 0.22, dot(color, vec3(0.3333))));

    gl_FragColor = vec4(color, 1.0);
  }
`;










































