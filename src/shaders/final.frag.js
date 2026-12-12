export const finalFrag = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform vec2 uResolution;
  uniform float uTime;
  uniform float uDive;
  uniform float uAberration;
  uniform float uVignette;

  varying vec2 vUv;

  float rand(vec2 co) {
    return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453);
  }

  void main() {
    vec2 uv = vUv;
    vec2 centered = uv - 0.5;
    float radius = length(centered);

    float warp = uDive * 0.018 * radius * radius;
    uv = 0.5 + centered * (1.0 - warp);

    float aberration = (uAberration + uDive * 0.0065) * radius * radius;
    vec3 color;
    color.r = texture2D(tDiffuse, uv + centered * aberration).r;
    color.g = texture2D(tDiffuse, uv).g;
    color.b = texture2D(tDiffuse, uv - centered * aberration).b;

    float vignette = smoothstep(0.92, 0.22, radius * 1.22);
    color *= mix(1.0 - uVignette, 1.0, vignette);

    float grain = (rand(uv * uResolution + fract(uTime) * 91.7) - 0.5) * 0.028;
    color += grain;

    color = pow(max(color, 0.0), vec3(0.985));
    gl_FragColor = vec4(color, 1.0);
  }
`;
