import * as THREE from 'three';

export function createSky() {
  const uniforms = {
    aspect: { value: 1 },
    time: { value: 0 },
    phase: { value: 0 },
    dive: { value: 0 },
    orbit: { value: new THREE.Vector2() },
    center: { value: new THREE.Vector2() },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    depthTest: false,
    depthWrite: false,
    vertexShader: `
      varying vec2 screenUV;
      void main() {
        screenUV = uv;
        gl_Position = vec4(position.xy, 0.999, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 screenUV;
      uniform float aspect, time, phase, dive;
      uniform vec2 orbit, center;

      float hash(vec2 p) {
        p = fract(p * vec2(.3183099, .3678794) + .13);
        p *= 17.0;
        return fract(p.x * p.y * (p.x + p.y));
      }

      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.,0.)), f.x),
                   mix(hash(i + vec2(0.,1.)), hash(i + vec2(1.,1.)), f.x), f.y);
      }

      void main() {
        vec2 p = (screenUV - .5) * vec2(aspect, 1.);
        vec2 q = p - center;
        float orbitSin = sin(orbit.x);
        vec2 dustUV = vec2(q.x * 2., q.y * 3.) + vec2(orbitSin * 1.8, orbit.y * 1.4);
        float wisps = noise(dustUV) * .58 + noise(dustUV * 2.3 + 5.3) * .29
                    + noise(dustUV * 6.2 - 3.) * .13;
        float cloud = exp(-dot(q - vec2(.08,.06), q - vec2(.08,.06)) * 2.35);
        float filament = exp(-abs((q.y - .22 * q.x) * 2.1 + .27 - wisps * .54) * 4.);
        vec3 normalSky = vec3(.0017, .00135, .0022);
        vec3 dustColor = mix(vec3(.009, .0046, .0080), vec3(.010, .0042, .023), phase * .46);
        normalSky += dustColor * cloud * (.14 + pow(wisps, 2.) * filament * 2.2);
        normalSky += vec3(.0011, .0015, .0036) * cloud * max(q.y + .32, 0.);

        float r = length(p);
        float a = atan(p.y, p.x);
        float curl = sin(a * 3. + r * 6. + time * .12) * .055
                   + cos(a * 5. - time * .09) * .026;
        float halo = exp(-abs(r - .37 - curl) * 10.);
        vec2 angleUV = vec2(cos(a), sin(a));
        float threads = pow(noise(vec2((r + curl) * 29., time * .08) + angleUV * 4.3), 3.5);
        float arc = pow(max(0., sin(a * 2. - .7 + r * 5.)), 2.);
        float border = smoothstep(.09, .45, r) * exp(-r * .52);
        vec3 farSky = vec3(.0022, .0015, .0046) + vec3(.032, .012, .059) * halo * border
                      * (.43 + threads * 1.6) * (.36 + .64 * arc);
        float afterimage = exp(-abs(r - .427 - curl * .78) * 89.)
                         * pow(max(0., cos(a + .88 + r)), 4.0);
        farSky += vec3(.036, .021, .057) * afterimage * (.31 + threads * .63);
        gl_FragColor = vec4(mix(normalSky, farSky, smoothstep(.64, 1., dive)), 1.);
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -5;

  return {
    mesh,
    update(state, width, height, offsetX, offsetY) {
      uniforms.aspect.value = width / height;
      uniforms.time.value = state.time;
      uniforms.phase.value = state.phase;
      uniforms.dive.value = state.dive;
      uniforms.orbit.value.set(state.yaw, state.pitch);
      uniforms.center.value.set(offsetX * width / height, -offsetY);
    },
  };
}
